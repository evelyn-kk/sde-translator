//! Provider 白名单与鉴权方式。
//!
//! 前端负责构造请求体，但**不允许**指定任意目标地址或鉴权头：
//! URL 主机名必须命中此处的白名单，鉴权头由原生层根据 Provider 注入。
//! 这样即使前端代码出现缺陷，API Key 也不会被发往第三方地址。

/// 鉴权头的注入方式。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthStyle {
    /// `Authorization: Bearer <key>`（OpenAI 兼容）。
    BearerToken,
    /// `x-goog-api-key: <key>`（Google Gemini）。
    GoogleApiKeyHeader,
}

#[derive(Debug, Clone, Copy)]
pub struct ProviderSpec {
    pub id: &'static str,
    /// 允许访问的主机名（精确匹配，必须是 https）。
    pub allowed_hosts: &'static [&'static str],
    pub auth: AuthStyle,
}

pub const PROVIDERS: &[ProviderSpec] = &[
    ProviderSpec {
        id: "kimi",
        allowed_hosts: &["api.moonshot.cn", "api.moonshot.ai"],
        auth: AuthStyle::BearerToken,
    },
    ProviderSpec {
        id: "deepseek",
        allowed_hosts: &["api.deepseek.com"],
        auth: AuthStyle::BearerToken,
    },
    ProviderSpec {
        id: "gemini",
        allowed_hosts: &["generativelanguage.googleapis.com"],
        auth: AuthStyle::GoogleApiKeyHeader,
    },
];

pub fn find(provider_id: &str) -> Option<&'static ProviderSpec> {
    PROVIDERS.iter().find(|p| p.id == provider_id)
}

/// 校验目标 URL 是否属于该 Provider 的白名单。
pub fn is_allowed_url(spec: &ProviderSpec, raw_url: &str) -> bool {
    let Ok(url) = url::Url::parse(raw_url) else {
        return false;
    };
    if url.scheme() != "https" {
        return false;
    }
    match url.host_str() {
        Some(host) => spec.allowed_hosts.iter().any(|h| *h == host),
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_providers_resolve() {
        for id in ["kimi", "deepseek", "gemini"] {
            assert!(find(id).is_some(), "{id} 应在白名单中");
        }
        assert!(find("openai").is_none());
    }

    #[test]
    fn accepts_only_https_allowlisted_hosts() {
        let kimi = find("kimi").unwrap();
        assert!(is_allowed_url(
            kimi,
            "https://api.moonshot.cn/v1/chat/completions"
        ));
        // http 明文
        assert!(!is_allowed_url(
            kimi,
            "http://api.moonshot.cn/v1/chat/completions"
        ));
        // 其它主机
        assert!(!is_allowed_url(kimi, "https://evil.example.com/v1"));
        // 把白名单域名放进用户名/路径里也不应通过
        assert!(!is_allowed_url(
            kimi,
            "https://evil.example.com/api.moonshot.cn/v1"
        ));
        assert!(!is_allowed_url(
            kimi,
            "https://api.moonshot.cn.evil.example.com/v1"
        ));
        // 跨 Provider 也不允许
        assert!(!is_allowed_url(kimi, "https://api.deepseek.com/v1"));
    }

    #[test]
    fn rejects_malformed_urls() {
        let gemini = find("gemini").unwrap();
        assert!(!is_allowed_url(gemini, "not a url"));
        assert!(!is_allowed_url(gemini, "file:///etc/passwd"));
    }
}
