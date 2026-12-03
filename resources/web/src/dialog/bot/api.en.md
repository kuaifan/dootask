## API Documentation

---

## 1. Bot Proactive Message Sending

<details>
<summary>
    <span style="font-size:1.25em;font-weight:bold;padding-left:8px">Send Text Message API</span>
</summary>
<br>

**Description**: Developers can call this API to allow the bot to proactively send text messages to specified conversations (groups or private chats). This is a proactive push interface, suitable for scenarios where the bot needs to send scheduled notifications, alerts, and other proactive messages.

#### API Information

| Property | Value |
|------|------|
| **Request Method** | POST |
| **API Endpoint** | `{{sendApiUrl}}` |
| **Authentication** | Authenticate via version and token in request headers |
| **Timeout** | 30 seconds |

#### Request Headers

| Parameter | Value | Required | Description |
|--------|-----|------|------|
| `version` | `{{version}}` | √ | System version number |
| `token` | Bot Token | √ | Bot access token, available in bot settings |

#### Request Parameters

| Parameter | Description | Type | Required | Example |
|--------|------|------|------|--------|
| `dialog_id` | Dialog ID | string | √ |  |
| `text` | Message content | string | √ |  |
| `text_type` | Text type | string | | html or md |
| `key` | Unique message identifier | string | | Auto-generated if left empty |
| `silence` | Silent mode | string | | yes or no |
| `reply_id` | Reply message ID | string | |  |

</details>

---

## 2. Webhook Event Push

**Description**: When specific events occur, the system will automatically send POST requests to the Webhook URL configured for the bot, pushing event data. This is a passive receiving mechanism, suitable for scenarios where the bot needs to respond to user messages, monitor group events, etc.

**Important Notes**:
- Ensure the Webhook URL is accessible and can respond within the timeout period
- Recommend verifying the signature of pushed data to ensure the source is trustworthy
- Webhook interface should return a response (200 OK) as quickly as possible; complex business logic should be handled asynchronously

<details>
<summary>
    <span style="font-size:1.25em;font-weight:bold;padding-left:8px">Message Received Event (<code>message</code>)</span>
</summary>
<br>

**Trigger Timing**: When the bot receives a new message in a conversation (including being @mentioned or private messages), the system will automatically push to the configured Webhook URL.

**Timeout**: 30 seconds

**Use Cases**: Intelligent Q&A, keyword replies, message logging, automatic customer service, etc.

#### Push Parameters

| Parameter | Description | Type |
|--------|------|------|
| `event` | Event type, fixed value `message` | string |
| `text` | Text content of the message | string |
| `reply_text` | If it's a reply message, contains the text content of the replied message | string |
| `token` | Bot Token | string |
| `session_id` | Session ID {{sessionDesc}} | string |
| `dialog_id` | Dialog ID | string |
| `dialog_type` | Dialog type | string |
| `msg_id` | Message ID | string |
| `msg_uid` | User ID of message sender | string |
| `msg_user` | Detailed information of message sender (nickname, avatar, etc.) | object |
| `mention` | Whether the bot was @mentioned | boolean |
| `bot_uid` | Bot ID | string |
| `version` | System version | string |
</details>

<details>
<summary>
    <span style="font-size:1.25em;font-weight:bold;padding-left:8px">Dialog Open Event (<code>dialog_open</code>)</span>
</summary>
<br>

**Trigger Timing**: When a user opens a conversation window with the bot (first time or re-entry), the system will push this event.

**Timeout**: 10 seconds

**Use Cases**: Welcome messages, menu display, session initialization, user behavior statistics, etc.

#### Push Parameters

| Parameter | Description | Type |
|--------|------|------|
| `event` | Event type, fixed value `dialog_open` | string |
| `dialog_id` | Dialog ID | number |
| `dialog_type` | Dialog type | string |
| `group_type` | Group type (only for group conversations) | string |
| `dialog_name` | Dialog name (group name or user nickname) | string |
| `member` | Information of member opening the session | object |
| `operator` | Operator information (usually same as member) | object |

</details>

<details>
<summary>
    <span style="font-size:1.25em;font-weight:bold;padding-left:8px">Member Join Event (<code>member_join</code>)</span>
</summary>
<br>

**Trigger Timing**: When a new member joins a group where the bot is present, the system will push this event.

**Timeout**: 10 seconds

**Use Cases**: New member welcome messages, group rules reminders, automatic permission assignment, member statistics, etc.

#### Push Parameters

| Parameter | Description | Type |
|--------|------|------|
| `event` | Event type, fixed value `member_join` | string |
| `dialog_id` | Group dialog ID | number |
| `dialog_type` | Dialog type, fixed as `group` | string |
| `group_type` | Group type | string |
| `dialog_name` | Group name | string |
| `member` | Information of joining member (nickname, ID, etc.) | object |
| `operator` | Operator information (inviter, same as member if self-joined) | object |

</details>

<details>
<summary>
    <span style="font-size:1.25em;font-weight:bold;padding-left:8px">Member Leave Event (<code>member_leave</code>)</span>
</summary>
<br>

**Trigger Timing**: When a member leaves or is removed from a group where the bot is present, the system will push this event.

**Timeout**: 10 seconds

**Use Cases**: Member change records, permission cleanup, departure reminders, member statistics, etc.

#### Push Parameters

| Parameter | Description | Type |
|--------|------|------|
| `event` | Event type, fixed value `member_leave` | string |
| `dialog_id` | Group dialog ID | number |
| `dialog_type` | Dialog type, fixed as `group` | string |
| `group_type` | Group type | string |
| `dialog_name` | Group name | string |
| `member` | Information of leaving member (nickname, ID, etc.) | object |
| `operator` | Operator information (remover, same as member if self-left) | object |

</details>

---

**Tip**: Please keep the bot Token secure, ensure the Webhook interface is stable and responds promptly. For more help, send the <span class="mark-color mark-set">/help</span> command.
