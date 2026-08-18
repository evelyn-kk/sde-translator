//! 翻译请求的网络边界。
//!
//! 前端构造与 Provider 相关的请求体，原生层负责：
//! 1. 校验目标地址是否在该 Provider 的白名单内；
//! 2. 从系统凭据库取出 Key 并注入鉴权头（Key 不进入 WebView）；
//! 3. 以 SSE 逐块回传原始 `data:` 负载，由前端按 Provider 格式解析；
//! 4. 将 HTTP / 网络失败归一化为 `AppError`。

use crate::error::{AppError, ErrorCode};
use crate::providers::{self, AuthStyle};
use crate::secrets;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::Mutex;
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::State;

/// 首字节等待时长：涵盖建连、排队与模型首 token。
const FIRST_CHUNK_TIMEOUT: Duration = Duration::from_secs(60);
/// 流式响应中相邻两块之间的最长间隔。
const IDLE_CHUNK_TIMEOUT: Duration = Duration::from_secs(45);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslateRequest {
    /// 前端生成的请求标识，用于取消。
    pub request_id: String,
    pub provider: String,
    pub url: String,
    pub body: serde_json::Value,
    pub stream: bool,
}

/// 回传给前端的流事件。`data` 是未解析的 Provider 原始负载。
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum StreamEvent {
    Chunk { data: String },
    Done,
}

#[derive(Default)]
pub struct HttpState {
    client: Mutex<Option<reqwest::Client>>,
    canceled: Mutex<HashSet<String>>,
}

impl HttpState {
    fn client(&self) -> Result<reqwest::Client, AppError> {
        let mut guard = self.client.lock().expect("http client 状态被污染");
        if let Some(client) = guard.as_ref() {
            return Ok(client.clone());
        }
        let client = reqwest::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .user_agent(concat!("sde-translator/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| {
                AppError::new(ErrorCode::Internal, "初始化网络客户端失败。")
                    .with_detail(e.to_string())
            })?;
        *guard = Some(client.clone());
        Ok(client)
    }

    fn mark_canceled(&self, request_id: &str) {
        self.canceled
            .lock()
            .expect("取消状态被污染")
            .insert(request_id.to_string());
    }

    fn take_canceled(&self, request_id: &str) -> bool {
        self.canceled
            .lock()
            .expect("取消状态被污染")
            .remove(request_id)
    }

    fn clear(&self, request_id: &str) {
        self.canceled.lock().expect("取消状态被污染").remove(request_id);
    }
}

/// 标记某次翻译请求为已取消；正在进行的流会在下一块数据处停止。
#[tauri::command]
pub fn cancel_translation(state: State<'_, HttpState>, request_id: String) {
    state.mark_canceled(&request_id);
}

#[tauri::command]
pub async fn translate_stream(
    state: State<'_, HttpState>,
    request: TranslateRequest,
    channel: Channel<StreamEvent>,
) -> Result<(), AppError> {
    let result = run(&state, &request, &channel).await;
    state.clear(&request.request_id);
    result
}

async fn run(
    state: &State<'_, HttpState>,
    request: &TranslateRequest,
    channel: &Channel<StreamEvent>,
) -> Result<(), AppError> {
    let spec = providers::find(&request.provider).ok_or_else(|| {
        AppError::new(
            ErrorCode::InvalidRequest,
            format!("未知的 Provider：{}", request.provider),
        )
    })?;

    if !providers::is_allowed_url(spec, &request.url) {
        return Err(AppError::new(
            ErrorCode::InvalidRequest,
            "请求地址不在该 Provider 的允许列表中。",
        ));
    }

    let key = secrets::read_key(spec.id)?;
    let client = state.client()?;

    let mut builder = client
        .post(&request.url)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .header(
            reqwest::header::ACCEPT,
            if request.stream {
                "text/event-stream"
            } else {
                "application/json"
            },
        )
        .json(&request.body);

    builder = match spec.auth {
        AuthStyle::BearerToken => builder.header(reqwest::header::AUTHORIZATION, format!("Bearer {key}")),
        AuthStyle::GoogleApiKeyHeader => builder.header("x-goog-api-key", key),
    };

    if !request.stream {
        builder = builder.timeout(FIRST_CHUNK_TIMEOUT);
    }

    let response = builder.send().await?;
    let status = response.status();

    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(AppError::from_status(status.as_u16(), &body));
    }

    if !request.stream {
        let body = response.text().await?;
        if state.take_canceled(&request.request_id) {
            return Err(AppError::new(ErrorCode::Canceled, "已取消。"));
        }
        channel
            .send(StreamEvent::Chunk { data: body })
            .map_err(channel_error)?;
        channel.send(StreamEvent::Done).map_err(channel_error)?;
        return Ok(());
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    let mut first = true;

    loop {
        if state.take_canceled(&request.request_id) {
            return Err(AppError::new(ErrorCode::Canceled, "已取消。"));
        }

        let wait = if first {
            FIRST_CHUNK_TIMEOUT
        } else {
            IDLE_CHUNK_TIMEOUT
        };
        let next = match tokio::time::timeout(wait, stream.next()).await {
            Ok(next) => next,
            Err(_) => {
                return Err(AppError::new(
                    ErrorCode::Timeout,
                    "等待模型响应超时，请重试或更换模型。",
                ))
            }
        };
        first = false;

        let Some(chunk) = next else { break };
        let chunk = chunk?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        for payload in drain_sse_payloads(&mut buffer) {
            if payload == "[DONE]" {
                channel.send(StreamEvent::Done).map_err(channel_error)?;
                return Ok(());
            }
            channel
                .send(StreamEvent::Chunk { data: payload })
                .map_err(channel_error)?;
        }
    }

    // 流自然结束：处理残留缓冲区（末尾可能没有空行分隔）。
    for payload in flush_sse_payloads(&mut buffer) {
        if payload == "[DONE]" {
            break;
        }
        channel
            .send(StreamEvent::Chunk { data: payload })
            .map_err(channel_error)?;
    }

    channel.send(StreamEvent::Done).map_err(channel_error)?;
    Ok(())
}

fn channel_error(e: tauri::Error) -> AppError {
    AppError::new(ErrorCode::Internal, "无法向界面回传翻译结果。").with_detail(e.to_string())
}

/// 从缓冲区中取出所有**完整**的 SSE 事件负载，保留未收尾的部分。
///
/// 只关心 `data:` 字段：注释行（`:`）、`event:`、`id:` 与 `retry:` 均被忽略。
/// 同一事件的多行 `data:` 按 SSE 规范用换行拼接。
fn drain_sse_payloads(buffer: &mut String) -> Vec<String> {
    let mut out = Vec::new();
    let normalized = buffer.replace("\r\n", "\n");
    *buffer = normalized;

    while let Some(idx) = buffer.find("\n\n") {
        let block: String = buffer.drain(..idx + 2).collect();
        if let Some(payload) = parse_sse_block(&block) {
            out.push(payload);
        }
    }
    out
}

/// 流结束时调用：把缓冲区里剩下的内容当作最后一个事件处理。
fn flush_sse_payloads(buffer: &mut String) -> Vec<String> {
    let rest = std::mem::take(buffer);
    parse_sse_block(&rest).into_iter().collect()
}

fn parse_sse_block(block: &str) -> Option<String> {
    let mut data_lines: Vec<&str> = Vec::new();
    for line in block.split('\n') {
        let line = line.trim_end_matches('\r');
        if let Some(rest) = line.strip_prefix("data:") {
            data_lines.push(rest.strip_prefix(' ').unwrap_or(rest));
        }
    }
    if data_lines.is_empty() {
        return None;
    }
    let joined = data_lines.join("\n");
    if joined.trim().is_empty() {
        return None;
    }
    Some(joined)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drains_only_complete_events() {
        let mut buf = String::from("data: {\"a\":1}\n\ndata: {\"b\"");
        let out = drain_sse_payloads(&mut buf);
        assert_eq!(out, vec![r#"{"a":1}"#]);
        assert_eq!(buf, "data: {\"b\"");

        buf.push_str(":2}\n\n");
        let out = drain_sse_payloads(&mut buf);
        assert_eq!(out, vec![r#"{"b":2}"#]);
        assert!(buf.is_empty());
    }

    #[test]
    fn handles_crlf_and_comment_lines() {
        let mut buf = String::from(": keep-alive\r\n\r\ndata: {\"x\":1}\r\n\r\n");
        let out = drain_sse_payloads(&mut buf);
        assert_eq!(out, vec![r#"{"x":1}"#]);
    }

    #[test]
    fn joins_multiline_data_fields() {
        let mut buf = String::from("data: line1\ndata: line2\n\n");
        let out = drain_sse_payloads(&mut buf);
        assert_eq!(out, vec!["line1\nline2"]);
    }

    #[test]
    fn ignores_event_and_id_fields() {
        let mut buf = String::from("event: message\nid: 7\ndata: {\"x\":1}\n\n");
        assert_eq!(drain_sse_payloads(&mut buf), vec![r#"{"x":1}"#]);
    }

    #[test]
    fn surfaces_done_sentinel_as_payload() {
        let mut buf = String::from("data: [DONE]\n\n");
        assert_eq!(drain_sse_payloads(&mut buf), vec!["[DONE]"]);
    }

    #[test]
    fn flush_returns_trailing_event_without_blank_line() {
        let mut buf = String::from("data: {\"tail\":true}\n");
        assert_eq!(flush_sse_payloads(&mut buf), vec![r#"{"tail":true}"#]);
        assert!(buf.is_empty());
    }

    #[test]
    fn flush_ignores_empty_remainder() {
        let mut buf = String::from("\n");
        assert!(flush_sse_payloads(&mut buf).is_empty());
    }

    #[test]
    fn splits_multiple_events_arriving_in_one_chunk() {
        let mut buf = String::from("data: a\n\ndata: b\n\ndata: c\n\n");
        assert_eq!(drain_sse_payloads(&mut buf), vec!["a", "b", "c"]);
    }
}
