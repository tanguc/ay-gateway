// Package claude provides authentication and token management functionality
// for Anthropic's Claude AI services. It handles OAuth2 token storage, serialization,
// and retrieval for maintaining authenticated sessions with the Claude API.
package claude

// LoginSuccessHtml is the page shown after a successful OAuth login. It has no
// close button or countdown: browsers only let a script close a window it opened itself.
const LoginSuccessHtml = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="color-scheme" content="dark">
    <title>Signed in - Claude</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            display: flex;
            justify-content: center;
            align-items: center;
            min-height: 100vh;
            margin: 0;
            padding: 1rem;
            background: #111318;
            color: #e6e6e6;
        }
        .container {
            text-align: center;
            max-width: 420px;
            padding: 2.5rem 2rem;
            background: #1b1e25;
            border: 1px solid #2c3039;
            border-radius: 12px;
        }
        .icon {
            width: 56px;
            height: 56px;
            margin: 0 auto 1.25rem;
            border-radius: 50%;
            background: #1f7a4d;
            color: #fff;
            font-size: 1.75rem;
            line-height: 56px;
        }
        h1 {
            margin: 0 0 0.75rem;
            font-size: 1.5rem;
        }
        p {
            margin: 0;
            color: #a8adb8;
            line-height: 1.5;
        }
        .setup-notice {
            margin-top: 1.5rem;
            padding: 1rem;
            border: 1px solid #5c4a1a;
            border-radius: 8px;
            background: #2a2412;
            text-align: left;
        }
        .setup-notice h3 {
            margin: 0 0 0.5rem;
            font-size: 0.95rem;
            color: #f0c96a;
        }
        .setup-notice a {
            color: #7fb2ff;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="icon">&#10003;</div>
        <h1>Signed in to Claude</h1>
        <p>You can close this tab and go back to your terminal.</p>
        {{SETUP_NOTICE}}
    </div>
</body>
</html>`

// SetupNoticeHtml is the HTML template for the setup notice section.
// This template is embedded within the success page to inform users about
// additional setup steps required to complete their Claude account configuration.
const SetupNoticeHtml = `
        <div class="setup-notice">
            <h3>Additional Setup Required</h3>
            <p>To complete your setup, please visit the <a href="{{PLATFORM_URL}}" target="_blank">Claude</a> to configure your account.</p>
        </div>`
