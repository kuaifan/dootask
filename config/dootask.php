<?php

return [

    // 系统设置开关：设为 'disabled' 时禁止通过接口修改系统设置（SystemController）
    'system_setting' => env('SYSTEM_SETTING'),

    // 许可证显示开关：设为 'hidden' 时隐藏系统许可证信息（Doo::license）
    'system_license' => env('SYSTEM_LICENSE'),

    // 移动 APP AI 界面开关：设为 true 时仅在移动 APP 隐藏 AI 相关界面
    'app_ai_hidden' => filter_var(env('APP_AI_HIDDEN', false), FILTER_VALIDATE_BOOLEAN),

    // 在线更新开关：设为 false 时禁止管理员在网页端发起系统更新（SystemUpdate）
    'online_update' => filter_var(env('ONLINE_UPDATE', true), FILTER_VALIDATE_BOOLEAN),

    // 演示账号：登录页展示的演示账号（SystemController::demo）
    'demo_account' => env('DEMO_ACCOUNT'),

    // 演示密码：登录页展示的演示账号密码（SystemController::demo）
    'demo_password' => env('DEMO_PASSWORD'),

    // 管理员密码修改开关：设为 'disabled' 时禁止修改管理员密码（User 模型）
    'password_admin' => env('PASSWORD_ADMIN'),

    // 创始人密码修改开关：设为 'disabled' 时禁止修改创始人密码（User 模型）
    'password_owner' => env('PASSWORD_OWNER'),

    // Manticore 全文搜索服务主机（ManticoreBase）
    'search_host' => env('SEARCH_HOST', 'search'),

    // Manticore 全文搜索服务端口（ManticoreBase）
    'search_port' => env('SEARCH_PORT', 9306),

    // AI 插件服务主机（AI::getEmbedding 走 ai 插件 /embeddings 免费向量模型）
    'ai_host' => env('AI_HOST', 'ai'),

    // AI 插件服务端口（AI::getEmbedding）
    'ai_port' => env('AI_PORT', 5001),

    // 文件回收站自动清空天数（DeleteTmpTask）
    'auto_empty_file_recycle' => env('AUTO_EMPTY_FILE_RECYCLE', 365),

    // 临时文件自动清理天数（DeleteTmpTask）
    'auto_empty_temp_file' => env('AUTO_EMPTY_TEMP_FILE', 30),

    // 远程图片抓取允许的内网主机白名单（逗号分隔，如 "img.corp.local,10.0.1.20,*.intranet.corp"）
    // 仅放行 RFC1918 等私有网段；环回地址、链路本地/云元数据及内部容器服务名始终禁止
    'remote_image_allow_hosts' => array_values(array_filter(array_map(
        static fn (string $host): string => strtolower(trim($host)),
        explode(',', (string) env('REMOTE_IMAGE_ALLOW_HOSTS', ''))
    ))),

    // APP 推送「系统配置」使用的官方 DooPush 应用（App Key 随客户端公开，不是密钥）
    'doopush_system' => [
        'base_url' => env('DOOPUSH_SYSTEM_BASE_URL', 'https://doopush.com/api/v1'),
        'app_id' => env('DOOPUSH_SYSTEM_APP_ID', '10'),
        'app_key' => env('DOOPUSH_SYSTEM_APP_KEY', 'dp_ak_eSqQPRXcjSR1xXtOrXGcHvjKGVEKarBA'),
    ],

    // WebDAV 协议硬限制；用户可配置值不能超过这里的上限
    'webdav' => [
        'max_file_bytes' => 1024 * 1024 * 1024,
        'lock_timeout_seconds' => 1800,
        'lock_max_timeout_seconds' => 7200,
    ],

    // 在线授权：appstore 授权中心地址（OnlineLicense；默认中央，测试可指向 dev appstore）
    'online_license_appstore_url' => env('ONLINE_LICENSE_APPSTORE_URL', 'https://appstore.dootask.com'),

    // 在线授权：租约剩余不足该天数时触发续期（OnlineLicense）
    'online_license_renew_within_days' => env('ONLINE_LICENSE_RENEW_WITHIN_DAYS', 20),

    // 在线授权：租约剩余不足该天数时在提醒（OnlineLicense）
    'online_license_warn_days' => env('ONLINE_LICENSE_WARN_DAYS', 7),

    // 在线授权：冻结（租约过期）后到吊销的宽限天数（OnlineLicense）
    'online_license_grace_days' => env('ONLINE_LICENSE_GRACE_DAYS', 14),

    // Bot Webhook 内网白名单（逗号分隔；支持精确 host/IP、*.corp.local 通配子域名，或 * 允许 RFC1918 等私有网段；环回/云元数据/内部容器名始终禁止）
    'bot_webhook_allow_hosts' => (string) env('BOT_WEBHOOK_ALLOW_HOSTS', ''),

    // 出站 HTTP 请求 TLS 证书校验开关：默认 true；私有化自签证书环境可设为 false 关闭校验
    'http_ssl_verify' => filter_var(env('HTTP_SSL_VERIFY', true), FILTER_VALIDATE_BOOLEAN),

    // 出站 HTTP 请求自定义 CA 证书路径（企业私有 CA 场景，文件存在可读时传递给 CURLOPT_CAINFO）
    'http_ca_bundle' => (string) env('HTTP_CA_BUNDLE', ''),

    // 主程序后端内网访问插件 Nginx 路由的根地址（联邦插件搜索用）
    'internal_nginx_url' => rtrim((string) env('INTERNAL_NGINX_URL', 'http://nginx'), '/'),

    // 应用最低版本：低于这里登记版本的应用不打开窗口、不加载扩展，提示需要更新（appid => 版本号）
    // 官方应用改用新协议发版后，在这里登记对应版本
    'app_min_versions' => [
        'ai' => '0.7.0',
        'approve' => '0.3.0',
        'asset-hub' => '0.2.0',
        'crm' => '0.2.0',
        'kpi' => '0.2.0',
        'mcp' => '0.2.0',
        'meeting-room' => '0.1.0',
        'memos' => '0.29.5',
        'okr' => '0.7.0',
        'payslip' => '0.2.0',
        'search' => '29.9.1',
    ],

];
