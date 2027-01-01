# Changelog

All notable changes to this project will be documented in this file.

## [1.14.0]

### Features

- Global Search now finds apps by name or Pinyin and searches installed apps' content on demand.
- Added quick search, cross-device favorite pinning, and category filters to the App Center.
- Upgraded bundled App Store to 0.13.0 with batch upgrade/uninstall, light/dark multi-image previews, and automatic cache refresh after updates.
- Updated bundled official apps (AI Center 0.8.3, Approve 0.4.1, Meeting Room 0.2.0, OKR 0.7.3, Search 29.9.3, etc.).

### Security

- Upgraded login token encryption and session checks, immediately revoking signed-out or deactivated devices and preventing QR login code reuse.
- Tightened access controls for private tasks, work reports, forwarded messages, and file share links.
- Fixed image cropping/compression security risks, hardened chat content sanitization, and blocked direct web access to sensitive config files.
- Blocked private network access for chat image fetching and bot webhooks (with an admin allowlist option), and enabled strict HTTPS by default.

### Performance

- Moved offboarding handoffs, LDAP sync, and plugin callbacks to background processing.

### Bug Fixes

- Fixed small emoji messages, lost floating drafts, group avatar direct chats, and message copying.
- Fixed reconnection loops, leftover desktop child windows, and duplicate mobile prompts on sign-out.
- Fixed midnight refresh flicker and layout shifts on the dashboard's "AI Today's Status" card.
- Fixed focus conflicts when modals or image previews cover embedded apps, and accidental back navigation after long browsing histories.
- Fixed math formula rendering, online previews for dot-prefixed files, and copying internal links for read-only files.

## [1.13.0]

### Features

- Added configurable **App Push Content Modes**: choose between **Full Content**, **Privacy Mode** (hides message plaintext and translates notifications into each recipient's language), or **Custom Format** (with quick variable insertion, separate group chat templates, and live preview for both direct and group chats).
- Integrated **FCM (Firebase Cloud Messaging)** push support in the Mobile App and fixed an issue where tapping a push notification failed to launch the app, improving notification delivery reliability.
- Enabled **AI Audio Transcription for Plugins**: installed plugins (such as Meeting Room) can now reuse the main app's speech model to transcribe audio seamlessly.
- Added **MCP Installed App Invocation** and upgraded the bundled **App Store to 0.10.0**: AI clients connected via Personal Access Tokens can now safely discover and invoke installed apps (such as Approve, Meeting Room, OKR, Asset Hub, and KPI) with the same permissions as the signed-in user.

### Bug Fixes

- Fixed an issue where pasting images copied from web pages into chat, document, or task editors could link to broken external URLs instead of uploading the image.
- Fixed an issue where max-height scroll containers (such as the client update dialog) failed to scroll properly, and adjusted the update modal height.
- Fixed a vertical alignment issue on numeric notification badges.

## [1.12.0]

### Features

- Added **Task Custom Fields**: configure global and project-level custom fields with full support for editing, filtering, and task templates across Web, Desktop, and Mobile Apps, integrated with AI Assistant, AI Employees, and global search.
- Upgraded **AI Deep File Editing & Editor AI Actions**: AI can now deeply read and make targeted edits across file formats, featuring inline diff review for rich text, real-time OnlyOffice collaboration, a floating AI bar on text/node selection, and a top-positioned AI submenu in right-click menus across editors.
- Upgraded **Floating Chat Windows & Desktop Standalone Windows**: chat popups are now modeless floating windows with one-click "Show in Messages" and quick switching between recent conversations; desktop standalone windows also support switching recent conversations with cleaner margins and hoverable online status.
- Improved **Organization & Department Management**: removed the 10-department limit per member; added an option to retain the previous head or admin as a regular member when changing/removing leadership, while preventing accidental removal of managed departments when editing user profiles; department selection now saves exactly what is selected, with a one-click prompt to include missing parent departments when only sub-departments are selected.
- Upgraded bundled **App Store to 0.8.1**: ships with the latest AI Center 0.8.0, OnlyOffice 10.0.0, Draw.io 32.8.0, Minder 0.2.0, and Approval 0.3.2 out of the box.

### Security

- Upgraded **Transport Encryption**: replaced the legacy encryption layer with modern full-traffic encryption covering all API requests and real-time push messages, working seamlessly over both HTTP and HTTPS with instant toggle switching; moved the setting to **System Settings → Account & Security**.

### Performance

- Sped up opening standalone windows (such as detached chat windows) in the Desktop client with preloading and parallelized startup.
- Cached related tasks and AI employees in task details with silent background refresh, eliminating layout flicker when reopening tasks.

### Bug Fixes

- Fixed an issue on iOS where returning to the app after extended background time could occasionally leave pages unresponsive, unclickable, or fail to load views.
- Fixed an issue where project, message, or task lists could occasionally appear blank under certain refresh timing.
- Fixed a brief first-frame header layout flicker when opening desktop standalone chat windows.
- Fixed an issue where locating messages across segmented AI conversation history could fail, and added a clear notice when the target message is no longer available.
- Fixed raw formatting markers occasionally appearing in AI Today's Status and run history summaries; refined the AI Assistant avatar display, default floating button position, and editor focus restoration after applying AI output.
- Fixed an issue where auto-saving in diagrams and mind maps cleared the undo history, and where dragging the AI floating window over embedded editors could stall.

### Miscellaneous

- Removed the built-in local MCP server from the Desktop client in favor of the standalone **MCP Server** plugin in the App Store, reducing client footprint and background resource usage.

## [1.11.0]

### Features

- Complete UI overhaul across the board: refreshed the dashboard, project board, Gantt chart, task details, instant messaging, cloud drive, calendar, App Center, and dark mode for a cleaner, more cohesive look and smoother workflows.
- Introduced **AI Employees**: configure role-specific AI employees with memory and focus management, permission mode controls, project and task delegation, proactive outreach and schedule reminders (such as morning briefings and overdue follow-ups), plus daily usage statistics.
- Major AI Assistant upgrade: added structured result cards, one-click adoption of task suggestions, smoother streaming replies, and an updated built-in feature knowledge base.
- New App Window & App Store 0.8.0: apps now support multiple display modes including full-page and windowed views, with real-time syncing of theme, language, and mobile safe areas from the main app; in-app toasts, alerts, and confirmation dialogs now use the main app's native styling for consistent interactions.
- Added **Personal Access Tokens** and app permission management: support fine-grained app access control and version compatibility checks, balancing extensibility with security.
- Major Desktop client upgrade: added multi-tab browsing and standalone app windows, along with improved window management, screenshot tools, and PDF export.
- Major Mobile App upgrade: refined chat, tasks, media browsing, and embedded app pages for smoother swiping and navigation.
- Improved task handoff workflows, file and WebDAV property syncing, as well as messaging and reporting collaboration details.

### Performance

- Added local caching for "AI Today's Status" on the dashboard so it renders instantly without flickering when switching or refreshing pages.
- Improved page transitions, list rendering, and everyday responsiveness across the entire app.

### Bug Fixes

- Fixed an issue where members without a nickname displayed as `***` in forwarded message previews, `@` reminders, and AI follow-ups.
- Hardened installation and online upgrade workflows, fixing multiple edge cases to improve upgrade stability in self-hosted environments.

### Security

- Upgraded the PHP runtime to 8.4.28 to further enhance system security and stability.

## [1.10.38]

### Bug Fixes

- Fixed an issue where the AI Assistant floating button was occasionally unresponsive, so slightly slower clicks now open it reliably.
- Fixed an issue where switching scenarios in the AI Assistant failed to save the current conversation; in-progress responses before switching are now also saved completely.

### Performance

- Clicking the AI Assistant now opens it immediately without stuttering from loading conversation history.

### Miscellaneous

- The AI Assistant now retains up to the 200 most recent conversations per scenario and automatically cleans up older ones.

## [1.10.35]

### Features

- Redesigned the mobile settings page: displays a profile card at the top, groups settings by category with current values shown inline, and moves Log Out to the bottom for easier browsing and updates.
- Updated image and video viewing in the Mobile App to a WeChat-style preview where swiping down closes the viewer.
- Simplified the long-press message copy options to **Copy** and **Select to Copy**, with Select to Copy opening a full-screen view for copying specific portions of text.
- Improved mobile navigation transitions: switching between the project list and project details, or opening Settings, Calendar, or Files from an app, now slides in from the right and slides out on back.
- Restored scroll positions when returning from other pages, with Messages and Contacts each remembering their own position independently.

### Bug Fixes

- Fixed an issue where Xiaomi devices failed to receive app push notifications and showed a blank DooTask notification when backgrounded.
- Fixed an issue where the iOS app could not connect to servers accessed over HTTP via a public IP or domain.
- Fixed an issue on iOS where ongoing scrolling was interrupted while loading older messages.
- Fixed an issue in Safari where failed message images repeatedly attempted to reload during scrolling.
- Fixed an issue on mobile message search where the top search bar had rounded corners.
- Fixed an issue in the Contacts department view where long-pressing a contact to open the context menu still navigated into the contact's detail page.
- Fixed several display issues on the Files page: lingering tap highlights on touchscreens, the search box sitting too close to the title on narrow screens, and incorrect list heights.
- Fixed an issue where services could fail to work properly after a fresh installation.

### Performance

- Smoother conversation and task detail opening on mobile: plays the open animation immediately with placeholder content, eliminating lag and blank screens.
- Smoother message list scrolling and long-press menus, even in chats with large message histories.
- Smoother project boards: updates in one column no longer affect other columns, and column header menus now load lazily on first open.

## [1.10.12]

### Features

- Upgraded the Mobile App to the new client: fixed keyboard overlap over the input box, infinite location loading spinners, and clipped meeting pages, with a more compact iPad layout and smoother, more reliable performance overall.
- Overhauled app push notifications: integrated vendor push channels for Xiaomi, OPPO, vivo, Honor, and Meizu so messages arrive promptly even when the app is backgrounded; tapping a notification opens the corresponding conversation directly.
- Updated the **App Push** system setting to three modes (**System Config / Custom / Off**); the default System Config works out of the box without registering any accounts, replacing the legacy Umeng push integration.
- Added app update checks: automatically checks on launch and adds a **Check for Updates** button next to **Version** in Settings, redirecting iOS users to the App Store and downloading the installer directly on Android when a new version is available.
- Refined the mobile dashboard UI: immersive status bar, inline titles and icons, right-aligned due dates, and automatic hiding of empty sections for a cleaner view.
- Unified the team switcher button style at the top of mobile Projects and Contacts with a larger tap target and icon highlight when a team is selected.

### Bug Fixes

- Fixed an issue where mobile devices could still receive push notifications after logging out.
- Fixed an issue where some OPPO devices failed to receive app push notifications.
- Fixed an issue where missing system setting entries caused read errors; missing items now automatically fall back to default values.

### Performance

- Optimized background data synchronization for full-text search so it no longer blocks the background task queue, allowing other background jobs to run more promptly.

### Security

- Upgraded the PHP runtime to 8.4.27 to patch two recently disclosed critical remote code execution vulnerabilities (CVE-2026-109618, CVE-2026-109619); all self-hosted users are strongly advised to update promptly.

## [1.9.66]

### Features

- Added a **Department** view to Contacts: switch between alphabetical and department views to browse members and headcounts by department tree; members load lazily on expand for faster loading in large teams.
- Recurring tasks now automatically link newly generated tasks back to the original task for easy traceability across occurrences.
- Linking or unlinking tasks now records an activity log entry on both tasks so relationship changes are always clear.

### Bug Fixes

- Fixed a 404 error when unlinking tasks so task links can now be removed properly.
- Fixed an issue where certain Word documents with comments interrupted file syncing and prevented subsequent files from being indexed for search.

### Security

- Hardened Contacts member search to resolve a security vulnerability when filtering by department.

## [1.9.59]

### Features

- Admins can now update the server directly from the web UI: added a **System Update** entry in the Settings menu and avatar dropdown, requiring password re-authentication and displaying real-time progress, logs, and results; the database is automatically backed up before updating, and updates abort if local modifications are detected to protect data.
- Consolidated built-in features—including Work Reports, Calendar, My Favorites, Recently Opened, and Attendance Check-in—under the **System Features** app so they can be toggled on or off as needed; disabled features are automatically hidden from the App Center, avatar menu, and left navigation.
- Added multi-select filter combinations on the Projects page: filter simultaneously by status (including unscheduled), tags, and assignees with selected counts and one-click clear; filter results stay consistent across Board, List, and Gantt views.
- In project List view, the group selector dropdown now displays the task count for each group.
- Consolidated dashboard view toggles into **List | Quadrants | Department Overview** for more intuitive switching.
- Added customizable default drawer width for plugin menus to better accommodate different plugin layouts.
- Moved the AI Assistant floating button visibility toggle to **Apps → AI Assistant → Preferences**.
- Clarified client update prompts: standardized the label to **Client** and unified the update button text to **Update Now**.

### Bug Fixes

- Fixed an issue where recurring tasks with custom day intervals continuously generated duplicate tasks once due; recurring tasks now generate as scheduled.
- Fixed an issue in the Desktop client where opening a shared file (such as an Excel preview) in a new tab prompted "Please log in to continue" or "Session expired".
- Fixed an issue in project List view where "My Tasks" erroneously displayed "No tasks" even when the add-task entry was present.
- Fixed an issue where AI-related search indexes could repeatedly trigger full resyncs when the search service restarted or was temporarily unavailable.
- Refined task editor height, member picker spacing, and removed extra borders and shadows on keyboard-focused menu items for a cleaner interface.

## [1.9.36]

### Features

- Added task handoff and department assignment: when enabled by an admin, teams can track assignee handoffs and task status history, attach notes when assigning owners, and configure assignment scopes for department leads and department admins.
- Refreshed the dashboard with clearer personal task lists and four-quadrant views with dark theme support; team priorities are now displayed as a donut chart where clicking a slice filters matching tasks.
- Project tables now support selecting visible sections by due date, scheduled, overdue, and unscheduled groups, remembering selections per project; filter menus also expand on hover.
- Added custom logo and system name support on the login page, displaying the configured branding consistently across web, desktop, and mobile.
- Changed project settings to a right-hand drawer (full-screen on narrow viewports) with sticky Save and Cancel buttons at the bottom for easier handling of long forms.
- Added right-click removal of selected assignees and collaborators during task creation; the member picker modal now supports removing selections via avatar close buttons or the Backspace key, with improved touch interactions and department list layout.
- Allowed deployment admins to independently hide AI-related entries in the mobile app without affecting web or desktop clients.

### Bug Fixes

- Fixed an issue where unclaimed tasks lacked an option to assign an owner; authorized members can now set an owner via the **Add** menu in task details.
- Fixed an issue where blank rows appeared when adding tasks in project List view.
- Fixed an issue where insufficient read permissions on the knowledge base could prevent the AI Assistant from accessing product and app documentation.
- Refined task detail header height, handoff history loading icons, and project archive menu grouping for better layout and usability.

## [1.9.18]

### Features

- Added WebDAV file access: manage **My Files** and **Shared Files** directly in clients like Finder and File Explorer; admins can control access scope, and members can individually create, revoke, and clean up device app passwords.
- Added **Collaboration Files** to the Files page to centrally browse files and images from chats, project group chats, and tasks, with filtering by source, type, and sender; the Desktop client also displays download status and lets you reveal files directly in their local folder.
- Added a floating button visibility toggle for the AI Assistant so users can hide the floating bubble per device while keeping keyboard shortcuts and other AI entry points available.
- Reorganized System Settings groups and tabs for faster access to common options, and enabled the Department Lead view by default for easier team task oversight.

### Bug Fixes

- Disabling user registration now hides the registration link on the login page and improves disabled-state notices and login transition animations so users are not led into an unavailable sign-up flow.
- Fixed an issue where deactivated members caused group chat member counts to fluctuate.
- Fixed an issue in System Settings where column template and task priority input fields could be unexpectedly cleared, and improved the editing experience.
- Fixed narrow-screen overflow and alignment issues in the Collaboration Files filter bar, file list, and certain Files page actions.
- Extended the online license request timeout to reduce failures on slower networks.
- Fixed an issue where incorrect permissions on project directories or static files could cause installation, build, or web asset loading failures.
- Improved dashboard warning notices and mobile badge positioning and rendering.

### Performance

- Optimized Collaboration Files indexing and caching to reduce redundant loads, making filtering and switching smoother with large file counts.

## [1.8.89]

### Features

- Added a Manager View to the admin dashboard to review team tasks by department, along with clearer personal views for to-do, overdue, today, and upcoming tasks.
- Upgraded semantic search to smarter automated vector retrieval for more accurate results, with automatic index syncing whenever content is updated.
- Added **Re-edit** support after recalling text or Markdown chat messages so you can restore and continue editing the original content within the allowed window.
- Micro-apps now display clear error prompts with Retry and Close actions when loading fails.
- **My Files** now includes shared files and prioritizes cached content when switching sections for smoother file browsing.

### Bug Fixes

- Fixed an issue where AI Assistant model-hiding settings did not take full effect; if an active model is hidden, the assistant now automatically switches to an available model.
- Fixed inconsistent default expanded states for pending task groups on the dashboard.
- Fixed display and state synchronization issues across message recall, file switching, and certain network error scenarios.

### Performance

- Optimized the mobile dashboard layout and task group styling to reduce clutter and improve browsing and interaction.

## [1.8.69]

### Features

- Redesigned the Files page into **My Files** and **Shared Files** sections, with additional filters in Shared Files for **Shared by Me** and **Shared with Me**, and consolidated the top toolbar into a single row for cleaner browsing and switching.
- Added support for hiding selected AI Assistant models from regular users to keep the model list concise; if a currently selected model is hidden, it automatically switches to an available model.

### Bug Fixes

- Fixed an issue where custom app **Visible to Everyone** settings sometimes failed to apply, and where visibility reset to **Admins Only** upon re-editing.
- Fixed an issue where deleted or archived projects continued generating recurring tasks; relevant members can now also open and delete remaining tasks under those projects.

## [1.8.64]

### Features

- Major large-file upload upgrade: removed the 1 GB single-file limit across Cloud Drive, chat, task attachments, avatars, system images, and editor paste uploads; identical files now upload instantaneously via hash deduplication, and interrupted uploads support resumable transfers.
- Added app menu badges: plugins and micro-apps can now display numeric counters or red dot notifications on menu entries even when closed, clearing automatically once opened, with full support on the mobile bottom navigation bar.
- Added multi-license selection at login: when an account has multiple available licenses, a modal lets you choose which license to use for the session.
- Redesigned the License page: displays only core details when healthy, surfaces prominent alerts for upcoming expiration, expired licenses, or device mismatches, and lets you expand full license details for clearer status visibility.
- Added a one-line install/upgrade script supporting both Chinese and English CLI prompts for streamlined deployment and upgrades.
- Placed the official **Doo AI** group at the top of the AI Assistant model selector dropdown for quicker access.

### Bug Fixes

- Fixed an issue where login CAPTCHA images failed to display in certain environments.
- Fixed an issue where read-only members could still see and click the file **Delete** action; delete controls now match actual permissions.
- Fixed a display issue with the mobile AI Assistant in modal mode, restoring proper centered modal positioning.
- Fixed deployment issues where web services occasionally failed to auto-start after installation, residual data remained after uninstallation, or updates as an administrator were blocked.

### Performance

- Optimized app menu badge calculation to reduce redundant reads and speed up loading.

## [1.8.45]

### Features

- Major AI Assistant upgrade: can now navigate pages directly and assist with actions; replies support one-click copy, timestamps, and thumbs-up/down feedback; long prompts can be expanded to view in full; the floating chat window supports swipe-back and `ESC` shortcuts to close, with improved mobile responsiveness and streaming output.
- Connected the AI Assistant to the product knowledge base so answers better reflect DooTask's actual features and workflows.
- Introduced the official **Doo AI** service with configurable reasoning depth per model so you can choose the best balance for each task.
- Added **Online Licensing**: self-activate or request a trial via email verification code with automatic renewal on expiration; switch seamlessly between online and offline licenses without conflicts and view license status at a glance.
- Displayed the Send button by default in mobile chat for more convenient messaging.

### Bug Fixes

- Fixed an issue where pressing Enter or Backspace while using Chinese, Japanese, or other IMEs could accidentally trigger message send or form submission.
- Fixed display issues with custom micro-app background colors in dark mode.
- Fixed an issue where closing a micro-app opened in a standalone window did not close the window itself.
- Fixed errors that prevented certain micro-apps from loading properly.
- Fixed incorrect URL protocol detection under certain reverse-proxy and HTTPS setups.
- Improved the tag input field to support multiple delimiters for smoother entry.
- Improved email delivery reliability and fixed inaccurate send timeout detection.

### Performance

- Upgraded the underlying runtime framework to Laravel 13 + PHP 8.4 for faster, more stable, and more secure performance.

### Miscellaneous

- Removed the built-in Approvals feature from the core app and moved it to the Approvals app / micro-app in the App Center; existing approval workflows remain available by installing the corresponding app.

## [1.7.90]

### Features

- Added a **Create Project** permission toggle in System Settings to restrict project creation to everyone, department leads, or specific users, automatically hiding the create button for unauthorized users.
- Added a **Projects & Tasks** tab to member profile cards to directly view a member's projects, pending tasks, and completed tasks for clearer team visibility.
- Added support for deleting completed approvals from approval details so initiators and admins can easily clean up obsolete records.
- Admins can now customize the name of the company-wide all-staff group chat for consistent team naming.

## [1.7.81]

### Features

- Added support for marking member email verification status in Team Management for easier account administration.
- System admins can now set or clear anyone's chat to-dos in any group for more flexible collaboration management.

### Bug Fixes

- Fixed an issue where AI Assistant push notifications had incomplete sender identity details.

### Performance

- Optimized large-file downloads for greater stability and throughput.

## [1.7.67]

### Features

- Chat to-dos now support reminder times that quote the original message and notify relevant members when due so important items aren't missed.
- Team Management now lets admins create or batch-import employee accounts along with department and job title details.
- Added chat to-do permission controls in System Settings to restrict who can set or clear chat to-dos for others.

### Bug Fixes

- Settings are no longer re-saved when unchanged, reducing redundant operations and improving stability.

### Documentation

- Added route usage restriction notes to help users understand routing rules clearly.
- Standardized reply language preference guidelines to ensure consistent Simplified Chinese responses.

## [1.7.55]

### Features

- Added a read-only Department Lead view to monitor department members' projects and tasks, scoped by visibility settings.
- Added support for primary and secondary leads across groups, projects, and departments for more flexible management.
- Added shared task templates with cross-project availability, search, and usage statistics for easier reuse of common tasks.
- Made the management page sidebar resizable by dragging to better fit different screen sizes.
- Improved the task creation UI with clearer template browsing and loading indicators.
- Added a helpful hint when selecting system default rules in project archive settings to prevent accidental changes.
- Improved table rendering in chat messages so cell content no longer wraps unexpectedly.
- Added support for choosing the translation model on demand to suit different use cases.

### Bug Fixes

- Fixed potential visibility or access anomalies during permission changes.
- Fixed inaccurate state detection for the AI auto-analysis toggle.
- Fixed an issue where user detail pages occasionally showed horizontal scrolling.
- Improved the app publishing workflow for greater release stability.

## [1.7.29]

### Features

- AI Assistant chat history is now saved automatically, so you can pick up past conversations even after switching devices or reopening the app.

### Bug Fixes

- Improved rendering clarity for tall images in the AI Assistant to reduce blurriness caused by compression.
- Fixed issues in some enterprise account environments where user search failed or password rules behaved abnormally.

## [1.7.23]

### Features

- Added support for signing in with non-email usernames, offering more flexible authentication and better compatibility with standard enterprise account environments.
- Further improved compatibility with Active Directory for smoother enterprise onboarding and sign-in.

### Bug Fixes

- Fixed sign-in issues in certain enterprise account environments, improving authentication stability and success rates.
- Fixed unclear error messages when uploads or publishing fail, making it easier to spot and resolve issues quickly.

## [1.7.20]

### Bug Fixes

- Improved LDAP sign-in for better Active Directory compatibility and more reliable enterprise account authentication.

## [1.7.14]

### Features

- Added combined message forwarding so you can batch-select and forward multiple messages at once.
- Added task filtering by project owner to help you find and organize tasks faster.
- Added support for unlinking tasks, giving you more flexibility to adjust task relationships.
- Added a toggle for AI auto-analysis so you can enable or disable it on demand.
- Added automatic conflict checks for app IDs and ports during installation and configuration updates to prevent misconfigurations and startup failures.
- Added support for custom AI service endpoints for more flexible integration and connectivity.

### Bug Fixes

- Fixed AI Assistant display issues on certain pages for a more consistent viewing and usage experience.

## [1.6.89]

### Features

- Added drag-and-drop and paste image upload support in the AI Assistant, allowing you to send images directly in conversations.
- Added multilingual output support for AI task suggestions to streamline cross-language workflows.
- Added a rule summary view in workflow settings so you can review rules at a glance without switching back and forth.

### Bug Fixes

- Fixed workflow status sync issues when switching, completing, or reopening tasks to prevent state mismatches.
- Fixed trigger conditions and avatar display issues for AI suggestions for a more reliable and consistent experience.
- Fixed incorrect prompt and notification text in certain places for clearer messaging.
- Fixed description formatting issues and duplicate owner entries for a cleaner layout.
- Fixed parsing failures when clicking AI-related links so they open reliably.
- Fixed file creation failures during upload caused by date formats in filenames being mishandled.
- Fixed connection status not updating properly during network errors to prevent the UI from getting stuck.
- Fixed intermittent failures in read-status checks for delayed notifications to keep alerts accurate.

## [1.6.51]

### AI Assistant Updates

- Added full-screen mode with draggable edges to resize the chat window.
- Added a draggable floating button that automatically snaps and collapses to the screen edge.
- Added ↑ / ↓ arrow key navigation through input history with support for editing and resending.
- Saved and restored sessions per context so conversations stay cleanly separated when switching views.
- Improved the display of multi-step action sequences for greater clarity.
- Added more prompt templates and randomized suggestions for quick inspiration.
- Enhanced file handling with support for reading text contents and chunked reading of large files.
- Improved search with more flexible matching and keyword lookup.
- Added AI assistance for selected frontend actions.
- Refined the "New" menu with a quick shortcut to the AI Assistant.
- Improved loading indicators during streaming responses.

### Other Updates

- Fixed an issue where dialogs and dropdown menus could be obscured.
- Improved keyboard shortcut responsiveness and event handling for smoother, more reliable interactions.
- Resolved other known issues and improved overall stability.

## [1.6.27]

### Features

- Added a global floating AI entry point for faster access to common actions anytime.
- Added windowed mode for the AI Assistant that automatically adapts to your current page context.
- Added support for custom AI titles across different contexts for clearer visual distinction.
- Added automatic retries when sync fails to reduce manual intervention and interruptions.

### Bug Fixes

- Fixed an issue where downloads occasionally failed to start.
- Fixed display glitches in dark mode and refined related interactions.
- Fixed an issue where the `@ mention` dropdown list was occasionally obscured.
- Fixed issues caused by inaccurate connection-state detection in certain scenarios.

## [1.6.10]

### Features

- Added Message Search to help you find chat history faster and more easily.
- Added conversation filtering in search to quickly locate content within a specific chat.
- Indexed file contents for search so you can find documents and references effortlessly.
- Upgraded the AI Assistant with Enter-to-send support, improved link handling, and a smoother UI.
- Enhanced tabs with drag-and-drop reordering, drag-to-merge insertion at target positions, and a new "More" menu entry.
- Redesigned the file management interface with clearer action areas and smoother usability.
- Upgraded speech-to-text for more stable recognition and smoother transcription.
- Added the ability to include subtasks—with their statuses automatically reset—when duplicating tasks or recurring tasks for faster reuse.
- Added cross-day check-in support and overlapping-time alerts for more accurate time tracking.
- Improved line-break rendering in approval details for easier reading.

### Bug Fixes

- Fixed an issue where uploading folders could hang.
- Fixed an issue where the unsaved-changes prompt failed to appear when closing windows or tabs, preventing accidental data loss.
- Fixed a potential crash after closing multiple tabs.
- Fixed an issue where subtask statuses failed to sync after moving a task across projects.
- Fixed errors caused by incomplete permission synchronization.
- Improved to-do completion indicators in the conversation list to show who actually completed the item last.

### Performance

- Optimized tab loading and preloading for faster page opening and smoother tab switching.
- Optimized loading of frequently used icons for faster and more reliable rendering.
- Streamlined search and AI workflows for faster overall responsiveness.

## [1.5.18]

### Features

- Improved search so you can quickly find tasks, files, and reports by ID, name, and more.
- Added support for setting a default priority to speed up creating new tasks.
- Enhanced slash commands with more consistent input, additional commands, and more accurate triggers and hints while typing.

### Bug Fixes

- Fixed an issue where a blank window could pop up in certain scenarios.
- Fixed display issues with the mention list in certain scenarios.
- Fixed inaccurate line-prefix detection that caused blank lines to be misidentified.

### Performance

- Improved data processing efficiency for smoother task and message operations.

## [1.5.5]

### Features

- Improved tooltips and descriptions for message list tools to make them easier to understand and use.

### Bug Fixes

- Adjusted how progress is displayed for tasks and subtasks for more accurate and consistent tracking.
- Optimized subtask data loading to reduce redundant requests and improve responsiveness.
- Fixed an issue where the system back button did not work properly on Android 16, restoring smooth back navigation.

## [1.4.99]

### Features

- Improved group profile editing with permission checks and name-change confirmations to prevent accidental edits.
- Replaced the group name edit trigger with a clearer edit button for better discoverability and usability.
- Improved micro-app menus and configuration logic with backward compatibility for legacy configs, preventing missing or unopenable menus after upgrades.

## [1.4.88]

### Features

- Added navigation controls with keyboard shortcuts and mouse gestures for faster, more efficient workflows.
- Refined the display logic of the top capsule bar so it adapts more intelligently to your current context.
- Updated the built-in App Store for a more reliable app installation and update experience.

### Bug Fixes

- Fixed an issue where micro-apps could not be opened in certain cases.

## [1.4.81]

### Features

- Refined the calculation rules for completed and incomplete tasks in daily and weekly reports for more accurate metrics.
- Improved push notification logic and added support for opening the linked micro-app directly when tapping a message.
- Updated the built-in App Store to improve overall usability and stability.

### Bug Fixes

- Fixed incorrect status evaluation and misaligned status highlight columns in task exports for cleaner output.
- Fixed an issue in task statistics exports where completed tasks without scheduled dates were omitted.
- Fixed loading states not updating promptly when closing apps for a smoother exit flow.
- Adjusted the minimum height of modal dialogs for cleaner visual presentation.
- Hardened security settings for embedded pages for safer browsing.

## [1.4.67]

### Features

- Added per-user "Incomplete Task Limit" settings to prevent overload and help teams pace their work.
- Added one-click archiving for completed tasks in the task list to keep views tidy.
- Added customizable micro-app menus so teams can configure and save menu items that match their workflows.
- Improved height behavior for windows and UI components so content scales cleanly across different window sizes.
- Updated the default AI Assistant model to a faster, more capable version for a better balance of speed and response quality.
- Polished the file management page with clearer lists and a more cohesive look between file previews and the side drawer.

### Bug Fixes

- Fixed an error that could occur when opening a new window on certain desktop devices.
- Fixed inaccurate height calculations for certain components in full-screen mode or during window resizing to prevent clipping and excess whitespace.
- Fixed positioning issues for compact modal dialogs so they display properly in full-screen mode.

## [1.4.43]

### Bug Fixes

- Fixed a 404 error occurring after sign-in.

## [1.4.35]

### Features

- Major upgrade to Work Reports: added creation, template generation, list and detail views, one-click AI summarization and analysis, and read/unread status tracking.
- Improved AI Assistant: added custom AI model selection, upgraded the default model, added language preference settings, and refined the UI and entry points.
- Added chat input history so you can cycle through previous messages using the Up and Down arrow keys.
- Added app sorting so you can customize the order of your app list.
- Enhanced text and content handling with automatic text extraction, more accurate content parsing, and friendlier long-text previews.
- Expanded user profiles and social features: added birthday, address, bio, and custom tag management; added group creation and mutual-group viewing on user detail pages with a more unified layout.
- Device and interaction polish: smoother touch interactions, better iPad adaptation and landscape layout, improved export menus, link opening, list scrolling, and context menus, plus a more readable privacy policy page.

### Bug Fixes

- Fixed overlapping UI elements on the Android share page for clearer display.
- Fixed dialog dimension calculations to prevent occasional message send failures.

### Performance

- Faster AI response times with shorter wait times.
- More stable and accurate speech recognition.
- Smoother scrolling and interactions across the app.

## [1.3.55]

### Features

- Added platform-level settings for apps to improve the overall user experience.
- Updated push notification logic so alerts arrive more promptly.
- Streamlined the app activation flow for better stability and faster response.
- Added app icon badge notifications on supported Android devices.

### Bug Fixes

- Fixed an issue where the confirm button in task actions could not be clicked.

## [1.3.38]

### Features

- Added **MCP server support and project management capabilities**: connect to MCP servers on desktop to create, update, and transition tasks.
- Enhanced **task management**: added promoting subtasks to main tasks, permission checks when moving tasks, and improved task visibility.
- Refined **date range and data handling logic** to improve performance and readability.
- Improved **database restore and install/update workflows** (added `sudo` checks).
- Improved **development environment configuration and frontend layout**, adding a minimum height to list items for clearer reading.

### Bug Fixes

- Fixed an issue where selected items could be accidentally deleted during IME composition.

## [1.3.15]

### Features

- Added **task linking**, task duplication, and template sorting.
- Enhanced **file features** with file thumbnails, drag-to-select, and previews.
- Added **favorite notes, recent visit history**, and **conversation renaming**.
- Improved **auto-archive logic**, **mutual group chat counts**, **department selection, and AI prompts**.
- Added an **emoji delete button**, task tag sorting, and enhanced user department management.

### Bug Fixes

- Fixed an issue where editor shortcuts triggered duplicate saves.
- Improved handover assignee selection and file access permission logic.
- Updated how message preview text is displayed.

## [1.2.75]

### Features

- Added **AI Assistant capabilities** to automatically generate messages, projects, and tasks.
- Added **data export** with support for multiple styles and formats.
- Overhauled Favorites to support messages, files, projects, and more.
- Improved **message delivery and file access permissions**.
- Added **task view history** and **department member synchronization**.
- Added a download pending state and guest file access support.

### Performance

- Optimized AI processing for group chat messages, significantly improving responsiveness.

### Bug Fixes

- Fixed an issue where error flags were not reset after sign-in.
- Fixed mention format conversion errors and missing-image fallback handling.
- Updated the App Store image version to 0.2.9.

## [1.2.49]

### Features

- Added **built-in browser navigation** and **view mutual groups** features.
- Added support for reordering project tasks.
- Improved error pages, task templates, and tag management.

### Bug Fixes

- Fixed an issue where group names could not be edited.
- Fixed timeline calculation errors in the Gantt chart.

## [1.2.21]

### Performance

- Optimized the download utility for faster file retrieval and download speeds.

### Bug Fixes

- Fixed incorrect status display for Supervisor scheduled tasks.
- Fixed an issue where the capsule button could not be clicked while an app was loading.

## [1.2.5]

### Features

- Added **mobile capsule layout** and the `setCapsuleConfig` method for custom app configuration.
- Added support for downloading entire folders as archives.

### Performance

- Improved message paste handling and content-type detection.
- Improved the check-in window with direct access to the check-in bot.
- Improved desktop access error handling, drawer styling, and micro-app loading logic.
- Cleaned up CSS syntax and improved app window interactions.

### Bug Fixes

- Fixed file loading failures and an issue where the `@` mention popup could not scroll.

## [1.1.66]

### Features

- Added completion status support for to-do items.
- Added customizable colors for workflows.
- Refactored core modules and updated request context handling.

### Bug Fixes

- Fixed text color conflicts in table messages.
- Fixed export errors.

## [1.1.56]

### Features

- Improved request context handling for greater system stability.

### Performance

- Refined app menus and error messages.
- Improved AI settings and internationalization support.
- Improved bot message reception, modal interactions, and search usability.

### Bug Fixes

- Fixed webhook deletion issues and avatar loading failures.

## [1.1.15]

### Performance

- Improved message preview rendering and app parameter loading speed.

### Bug Fixes

- Fixed image copy failures and an issue where emojis could not be submitted.

## [1.1.8]

### Bug Fixes

- Fixed bot message sending failures.
- Fixed an issue where app windows could not be displayed independently.

## [1.1.3]

### Features

- Added support for sending messages via system bots.
- Improved App Center and department list APIs.

### Performance

- Optimized new conversation creation, app loading, and AI support.

### Bug Fixes

- Fixed duplicate AI replies and invalid theme parameters.
- Fixed app call errors including selectUsers and address conversion.

## [1.0.88]

### Performance

- Improved App Store, desktop performance, and translation logic.
- Improved project tag selection and activity logs.
- Added support for project templates and increased limits (up to 50 templates and 100 tags).

### Bug Fixes

- Fixed tag sync errors and an issue where project members failed to claim tasks.
- Fixed incomplete menu rendering on certain screen sizes.

## [1.0.65]

### Performance

- Improved App Store performance and user experience.

## [1.0.61]

### Performance

- Improved client caching, device sign-in, and iPadOS compatibility.

### Bug Fixes

- Fixed an issue where some apps failed to open.

## [1.0.51]

### Features

- Added iframe mode support for micro-apps.
- Improved export functionality for check-ins, approvals, and tasks.

### Bug Fixes

- Fixed an issue where App Store parameters stopped taking effect.

## [1.0.45]

### Performance

- Improved local resource loading and variable support.
- Improved micro-app compatibility.

### Bug Fixes

- Fixed an issue where project chat windows could not be reopened.
- Fixed search box glitches and missing tag backgrounds.

## [1.0.37]

### Bug Fixes

- Fixed an issue where Work Reports and OKR pages failed to open.

## [1.0.31]

### Features

- Switched the desktop app to launch via a local web service for improved access stability.

### Bug Fixes

- Fixed approval list scrolling on mobile and errors when duplicating subtasks.

## [1.0.0]

### Features

- Added the App Store with installation detection and version management.

### Performance

- Updated the default AI model list.

### Bug Fixes

- Fixed an issue where translation could not be toggled after audio transcription.

(Simplified summary of the 0.x series below)

## [0.47.7]

### Features

- Added logging for attachment deletions.

### Performance

- Improved task message delivery, archive search, and long-press menu interactions.

### Bug Fixes

- Fixed blank task detail views and unresponsive bots.

## [0.46.74]

### Features

- Added search support for system sharing.

### Performance

- Improved general menus, video compression, and full-text search.

## [0.46.16]

### Features

- Added task sending, member details, and team conversation entry points.

### Performance

- Improved mobile tasks, calendar views, and mobile layouts.

### Bug Fixes

- Fixed sorting glitches, focus jitter, and issues when opening chats.

## [0.45.64]

### Features

- Added support for forwarding messages to AI to automatically start a new conversation.

### Performance

- Improved message windows, long-press menus, and privacy notices.

### Bug Fixes

- Fixed blank pages and link-click issues.

## [0.45.33]

### Features

- Added image-sending prompts on mobile.

### Performance

- Improved long-press menus, message recall logic, and internationalization support.

### Bug Fixes

- Fixed incorrect unread counts, out-of-order messages, and group management issues.

## [0.44.91]

### Features

- Added My Bots management

### Performance

- Optimized initialization and Docker configuration

## [0.44.91]

### Features

- Added "My Bots" management to view and configure custom bots

### Performance

- Optimized initialization logic and Docker environment configuration to improve system stability and deployment speed

## [0.44.74]

### Performance

- Optimized AI file parsing performance and WebSocket message handling
- Improved data loading efficiency and message delivery smoothness

## [0.44.67]

### Bug Fixes

- Fixed an image display error when viewing to-do items

### Performance

- Optimized data flow and unread message calculation logic
- Improved search experience and message stream rendering
- Enhanced workflow retrieval and forwarding stability

## [0.44.53]

### Features

- Added support for viewing the annotator by clicking the annotation icon
- Added support for sharing work reports and analyzing them with AI
- Added custom time limits for recalling and editing messages

### Bug Fixes

- Fixed an issue where departed members remained in workflows

### Performance

- Optimized message forwarding, draft saving, and notification display
- Improved the experience for work reports and quoted messages

## [0.44.19]

### Bug Fixes

- Fixed an issue where unread message jump-to reminders displayed incorrectly

### Performance

- Optimized message positioning mechanism and overall performance

## [0.44.15]

### Bug Fixes

- Fixed misaligned message search layout and translation inconsistencies

### Performance

- Optimized message positioning and Markdown message rendering

## [0.44.3]

### Bug Fixes

- Fixed an issue where check-in location detection failed

### Performance

- Optimized voice message sending and speech-to-text transcription
- Improved emoji and script handling logic
- Added support for holding Ctrl/Command to select multiple emojis consecutively

## [0.43.73]

### Bug Fixes

- Fixed an issue where fullscreen image previews could not be closed
- Fixed a bug where task sorting caused tasks to disappear

### Performance

- Added speech-to-text transcription for audio recordings
- Optimized data sorting and task display performance

## [0.43.49]

### Performance

- Added global search supporting team and task lookup
- Optimized message search and task details display
- Improved team management experience and UI interaction flexibility

## [0.43.18]

### Bug Fixes

- Fixed an issue where the initial AI chat had no conversation history

### Performance

- Added support for referencing files in AI chats and optimized rich media messages
- Improved work report viewing and text copying logic

## [0.43.7]

### Features

- Added support for Grok AI and Ollama AI

### Performance

- Optimized AI file analysis and parameter configuration
- Improved task referencing in AI conversations and message processing flow

## [0.42.85]

### Bug Fixes

- Fixed an issue where the message list did not update after recalling a message

### Performance

- Added OnlyOffice support for opening files larger than 100 MB
- Optimized emoji reaction updates and upload experience

## [0.42.79]

### Bug Fixes

- Fixed an intermittent issue where sub-windows lost session identity

### Performance

- Optimized the viewing experience for long message content

## [0.42.74]

### Performance

- Optimized approval workflows and multi-session support for AI bots
- Enhanced compatibility with custom models

## [0.42.61]

### Performance

- Added support for downloading files quoted in chat and improved message translation
- Added an option to display the AI thinking process for greater interaction transparency

## [0.42.57]

### Features

- Added the DeepSeek AI model and automatic HTTPS certificate renewal
- Added support for customizing the dashboard welcome message and ChatGPT Base URL

### Bug Fixes

- Fixed cross-region message expiration and file corruption issues
- Fixed a duplicate unique identifier error in weekly reports

### Performance

- Optimized dashboard task rules and overall performance

## [0.42.37]

### Bug Fixes

- Fixed copy failures on certain computers and task visibility errors

### Performance

- Updated the Dolphin emoji pack
- Optimized task conflict alerts and message push notifications

## [0.42.26]

### Features

- Added support for replacing web resources with local assets

### Bug Fixes

- Fixed an issue where the assignee was not updated after transferring an account
- Fixed dark theme color inversion during fullscreen previews

### Performance

- Optimized task boards and client performance
- Improved meeting, search, and loading experiences

## [0.42.3]

### Performance

- Optimized conversation read-status tracking and emoji reaction update logic

## [0.42.0]

### Bug Fixes

- Fixed incorrect emoji thumbnails and missing tasks on desktop
- Fixed an issue where subtasks did not move along with their parent task

### Performance

- Optimized desktop data flow and asset loading

## [0.41.92]

### Features

- Added quick replies and file references to task comments
- Improved mobile task sidebar display

### Performance

- Optimized file upload progress indicators and emoji selection
- Improved message list scrolling logic and group management

### Bug Fixes

- Fixed an issue where task subtasks could not be moved
- Fixed message loading flicker on mobile

## [0.41.74]

### Features

- Added AI-assisted document summarization
- Added support for linking approval flows with task automation

### Performance

- Optimized network requests and loading indicator logic
- Improved input box experience and project timeline rendering

## [0.41.48]

### Bug Fixes

- Fixed an issue where voice playback state did not reset
- Fixed an issue where read status occasionally failed to update

### Performance

- Optimized task reminder notifications and subtask status synchronization

## [0.41.36]

### Features

- Added mobile project filtering and keyword search for tasks
- Added display options for custom task fields

### Performance

- Optimized Gantt chart drag-and-drop and task card presentation
- Improved message draft saving and automatic recovery

## [0.41.21]

### Performance

- Optimized the approval experience and task reminder mechanism
- Improved database query performance and message queue responsiveness

## [0.40.96]

### Bug Fixes

- Fixed an issue where not all members appeared under task filter conditions

### Performance

- Optimized file loading and chat performance
- Improved scrolling, clicking, and drag-and-drop smoothness

## [0.40.64]

### Features

- Added AI support for automatically generating weekly report drafts
- Added task import templates and field mapping

### Performance

- Optimized file loading logic, approval list rendering, and chat responsiveness

### Bug Fixes

- Fixed issues where message drafts were not cleared and files could not be downloaded

## [0.39.82]

### Features

- Added voice message transcription with synchronized translation
- Added configurable keyboard shortcuts and chat window size memory

### Performance

- Optimized project file management and AI prompt response speed

### Bug Fixes

- Fixed issues on mobile where audio recording could not stop and timestamps were misaligned

## [0.39.25]

### Performance

- Optimized file caching mechanism and UI responsiveness
- Improved login flow and AI invocation logic

### Bug Fixes

- Fixed an issue where bot conversation windows could not be closed

## [0.38.74]

### Features

- Added automatic approval reminders and result notifications
- Added AI-assisted reply suggestions

### Performance

- Optimized offline message synchronization and multi-device read status
- Improved project list loading performance

## [0.38.42]

### Bug Fixes

- Fixed incorrect subtask status in the grouped task view

### Performance

- Optimized task moving and Gantt chart display
- Improved Android message notification logic

## [0.37.91]

### Features

- Added mobile voice-input transcription
- Added content reporting and a bottom navigation bar for tasks

### Performance

- Optimized dashboard task display and the logic for hiding unstarted tasks
- Improved chat toolbar styling and message update logic

### Bug Fixes

- Fixed missing navigation in the English Help Center
- Fixed broken layout in the report dialog and missing data in certain installations

## [0.37.32]

### Performance

- Optimized the task attachment menu display and Android button tap feedback
- Improved standalone window reading logic and message timestamp synchronization
- Added support for editing message to-dos and extending task deadlines by days
- Added voice message transcription
- Optimized mobile subtask display and to-do styling

## [0.37.17]

### Features

- Added red-dot badges for voice messages and quick bottom navigation
- Added content reporting and task completion time optimizations

### Performance

- Optimized forwarded message display, chat input box, icon tooltips, and approval notifications

### Bug Fixes

- Fixed missing English navigation and broken styling in the Help Center
- Fixed missing initial data during system setup

## [0.36.97]

### Features

- Added support for @mentioning members with a note when forwarding messages in group chats
- Added automated Android release publishing

### Bug Fixes

- Fixed an issue where saving images in task descriptions failed

### Performance

- Optimized task description revision history and file viewing logs
- Added checklist-style display for task descriptions
- Improved overall code structure and loading performance

## [0.36.84]

### Features

- Added support for displaying to-do lists within message content
- Optimized automatic message type detection and input box paste formatting

### Bug Fixes

- Fixed an issue where conversations displayed abnormally after closing the side reply window

### Performance

- Optimized network error messages and overall stability

## [0.36.78]

### Bug Fixes

- Fixed the "Unable to preventDefault inside passive event listener" error
- Fixed an issue where pasting a screenshot inserted two images
- Fixed placeholder text overlapping when typing Chinese

## [0.36.75]

### Features

- Opened PDF downloads in the system browser
- Restricted forwarding of approval content
- Added swipe-to-select emojis in the chat input box
- Updated the chat editor

### Performance

- Optimized message loading indicators, bot replies, and the Android experience

## [0.36.60]

### Features

- Added support for temporary account aliases

### Performance

- Optimized default browser opening rules and the image upload flow
- Improved meeting creation logic (bots are no longer required to join)
- Fixed dark mode window background compatibility issues
- Optimized network checks and the client meeting experience

## [0.36.49]

### Performance

- Optimized meeting room loading and overall experience

## [0.36.44]

### Features

- Improved dark mode display for approval images and polls

### Bug Fixes

- Fixed registration failures and an issue where minimized windows failed to activate
- Fixed an issue where messages in standalone windows did not update

### Performance

- Optimized caching rules and data retrieval mechanisms
- Optimized to-do push notifications and completion data synchronization

## [0.36.36]

### Features

- Added support for FCM and Huawei push notification categories
- Added support for hiding the top loading indicator in the reply message list
- Optimized task log display and task-creation visibility

### Bug Fixes

- Fixed an issue where quoted content was lost after editing a reply or forwarding a message

### Performance

- Improved version viewing, task creation, and message styling handling

## [0.36.26]

### Bug Fixes

- Fixed an issue where files could not be reopened after closing them

### Performance

- Optimized file opening logic and window management performance

## [0.36.10]

### Features

- Added quick description editing on mobile
- Optimized data handover for departing members and team management

### Performance

- Optimized conversation synchronization after network reconnection
- Improved mobile Gantt chart interactions and Markdown editor performance

## [0.35.82]

### Features

- Added table content export and approval status filtering
- Added quick task template selection on mobile

### Performance

- Optimized file loading and permission verification
- Improved the mobile input experience

### Bug Fixes

- Fixed incorrect approval results and template synchronization issues

## [0.35.51]

### Features

- Added emoji support in comments
- Added task forwarding and quick tagging

### Performance

- Optimized loading speed and interaction animation smoothness
- Improved task logging logic

### Bug Fixes

- Fixed issues where comments could not be deleted and certain system notifications appeared multiple times

## [0.35.22]

### Features

- Added mobile voice playback and playback speed controls
- Added a shared file section in group chats

### Performance

- Optimized file preview, transfer, and message playback logic

### Bug Fixes

- Fixed message misalignment and choppy voice playback on mobile

## [0.34.97]

### Features

- Added AI chat input suggestions and quick commands
- Added smart recognition of task links in message content

### Performance

- Optimized AI generation speed and chat rendering performance

### Bug Fixes

- Fixed misaligned AI replies and incorrect message references

## [0.34.76]

### Features

- Added custom grouping and filtering for task boards
- Added project member role differentiation and permission controls
- Added multi-select and batch operations for files

### Performance

- Optimized project file loading speed and caching strategies
- Improved chat history search performance and message rendering

### Bug Fixes

- Fixed abnormal mobile input box height and an issue where files could not be opened

## [0.34.45]

### Features

- Added approval workflow settings and custom node ordering
- Added department shared folders and file moving

### Performance

- Optimized approval details display and action responsiveness
- Improved large file upload stability and task reminder performance

### Bug Fixes

- Fixed unresponsive buttons in the approval interface
- Fixed truncated dates on the Gantt chart

## [0.34.19]

### Features

- Added system announcement push notifications
- Added task import templates and batch creation
- Added emoji reaction support

### Performance

- Optimized message push mechanisms and UI rendering logic
- Improved task loading speed on mobile

### Bug Fixes

- Fixed duplicate announcement notifications and message lag

## [0.33.88]

### Features

- Added department board view and custom label colors
- Added AI automatic summarization for meeting notes
- Added mobile file search and filtering

### Performance

- Optimized meeting synchronization and message sorting algorithms
- Improved emoji reactions and real-time status updates

### Bug Fixes

- Fixed formatting errors when exporting meeting minutes
- Fixed delayed refreshes in the file list

## [0.33.52]

### Features

- Added shared group announcements
- Added a quick-create entry for task templates
- Added speech-to-text input support

### Performance

- Optimized file loading logic and message resend mechanisms
- Improved chat window scrolling and jump-to-message performance

### Bug Fixes

- Fixed duplicate group announcements and speech recognition errors

## [0.32.97]

### Features

- Added daily and weekly report templates
- Added automatic task summary generation
- Added a quick-create task button

### Performance

- Optimized daily report generation speed and message storage performance
- Improved mobile input responsiveness and screen switching

### Bug Fixes

- Fixed issues where daily report content could not be saved and switching caused lag

## [0.32.63]

### Features

- Added group member permission settings and automatic invitations
- Added copy and paste support for table messages

### Performance

- Optimized table content loading and scrolling experience
- Improved task view rendering speed

### Bug Fixes

- Fixed truncated table content and data saving anomalies

## [0.31.92]

### Features

- Added a project analytics module
- Added a task burndown chart

### Performance

- Optimized chart rendering and data loading speed
- Improved project data filtering performance

### Bug Fixes

- Fixed misaligned charts and analytics failing to update

## [0.31.54]

### Features

- Added desktop keyboard shortcut support
- Added drag-and-drop folder uploads

### Performance

- Optimized file synchronization mechanisms and icon rendering performance
- Improved desktop window minimization logic

### Bug Fixes

- Fixed interrupted folder uploads and abnormal window resizing

## [0.30.78]

### Features

- Added a "Recently Used" app category
- Added support for importing and duplicating project templates

### Performance

- Optimized app launch speed and cache refresh mechanisms
- Improved login screen loading performance

### Bug Fixes

- Fixed task template import failures and incomplete image display

## [0.30.21]

### Features

- Added system update checks
- Added manual cache and log clearing

### Performance

- Optimized update check workflow and UI responsiveness
- Improved file writing stability

### Bug Fixes

- Fixed UI anomalies caused by uncleaned cache after updates

## [0.30.5]

### Features

- Added Dark Mode for mobile
- Added drag-and-drop task reordering

### Performance

- Improved scrolling performance and task animations
- Reduced message push latency and improved loading logic

### Bug Fixes

- Fixed task drag issues and message list misalignment

## [0.29.88]

### Features

- Added project template import and sharing
- Added quick subtask creation and task dependency configuration
- Added file version history and restore options

### Performance

- Improved project list loading and file caching strategy
- Improved task sorting performance and scrolling experience

### Bug Fixes

- Fixed incorrect task status display after moving a task
- Fixed file restore failures and version conflicts

## [0.29.52]

### Features

- Added automatic meeting minutes generation and export
- Added quick task filtering and search on mobile

### Performance

- Improved meeting content recognition and sync logic
- Improved mobile loading speed and navigation smoothness

### Bug Fixes

- Fixed missing meeting minutes content and voice recognition errors

## [0.29.14]

### Features

- Added project archiving and restoration
- Added custom tag colors and category filtering

### Performance

- Improved tag rendering performance and database query efficiency
- Improved archive list loading speed

### Bug Fixes

- Fixed abnormal member permissions after restoring a project

## [0.28.93]

### Features

- Added batch task move and copy
- Added multi-select and batch download for folders

### Performance

- Improved file loading and download speeds
- Improved performance for batch task operations

### Bug Fixes

- Fixed folder download failures and permission check errors

## [0.28.41]

### Features

- Added automatic daily work report generation and sharing
- Added project phase statistics and task completion rate display

### Performance

- Improved daily report generation speed and data calculation performance
- Improved chart loading logic

### Bug Fixes

- Fixed daily report calculation errors and export formatting issues

## [0.28.3]

### Features

- Added approval workflow templates
- Added color indicators for task priority

### Performance

- Optimized the approval workflow engine and form validation logic
- Improved task list sorting and filtering performance

### Bug Fixes

- Fixed missing approval records and unresponsive buttons

## [0.27.87]

### Features

- Added group file search and categorization
- Added quick filtering for recently uploaded files

### Performance

- Improved file search indexing and UI responsiveness
- Improved concurrent file upload performance

### Bug Fixes

- Fixed duplicate search results and invalid file paths

## [0.27.49]

### Features

- Added voice meetings with real-time transcription
- Added `@` mentions in task comments

### Performance

- Improved meeting stability and reduced speech recognition latency
- Improved comment loading and display logic

### Bug Fixes

- Fixed meeting disconnections and failures when sending task comments

## [0.27.18]

### Features

- Added file favorites
- Added cross-device sync for favorited files

### Performance

- Improved file loading performance and offline caching strategy

### Bug Fixes

- Fixed favorites sync issues and incorrect file status display

## [0.26.95]

### Features

- Added multi-language support (English / Thai / Japanese)
- Added automatic system language switching

### Performance

- Improved internationalization loading and translation caching logic
- Reduced language file size and improved read performance

### Bug Fixes

- Fixed an issue where the UI failed to update after switching languages

## [0.26.63]

### Features

- Added department approvals and hierarchy management
- Added custom conditional rules for approval workflow nodes

### Performance

- Improved approval evaluation logic and permission verification
- Improved approval record query performance

### Bug Fixes

- Fixed missing approval workflow nodes and unupdated statuses

## [0.25.82]

### Features

- Added Excel export for tasks
- Added table field mapping configuration

### Performance

- Improved export performance and format compatibility
- Improved task field alignment and styling logic

### Bug Fixes

- Fixed incomplete exported data and broken formatting

## [0.25.41]

### Features

- Added an AI Q&A assistant bot
- Added automatic task summarization and reply suggestions

### Performance

- Improved AI recognition speed and context comprehension logic
- Improved chat window performance and response time

### Bug Fixes

- Fixed AI response delays and duplicate replies in multi-turn conversations

## [0.25.10]

### Features

- Added project favorites and quick-access tags
- Added quick access to frequently used projects

### Performance

- Improved project loading and favorites sync logic
- Improved home page task display speed

### Bug Fixes

- Fixed out-of-sync favorite states and project list misalignment

## [0.24.93]

### Features

- Added task reminder time settings and custom recurrence intervals
- Added filtering and grouping tasks by priority
- Added a quick-add task button on desktop

### Performance

- Improved task list rendering and scrolling performance
- Improved reminder push delivery and notification display logic

### Bug Fixes

- Fixed missed task reminders and duplicate push notifications

## [0.24.57]

### Features

- Added permission settings and expiration controls for shared files
- Added share link access statistics and view logs

### Performance

- Improved file sharing logic and access performance
- Improved permission verification and API response speed

### Bug Fixes

- Fixed an issue where shared files remained accessible after expiring

## [0.24.12]

### Features

- Added batch message deletion and archiving
- Added multi-select actions for messages (move, mark, delete)

### Performance

- Optimized message storage structure and database cleanup mechanism
- Improved message search and pagination logic

### Bug Fixes

- Fixed duplicate archived messages and restore failures

## [0.23.94]

### Features

- Added smart work report templates and a weekly report generator
- Added quick project summary drafting with AI text polishing

### Performance

- Improved report generation speed and auto-save mechanism
- Improved report export and sharing experience

### Bug Fixes

- Fixed report template loading failures and layout issues

## [0.23.52]

### Features

- Added real-time collaborative editing for task descriptions
- Added live cursor indicators and conflict detection

### Performance

- Optimized sync algorithms and collaborative editing experience
- Improved real-time communication stability

### Bug Fixes

- Fixed task description edit conflicts and lost updates

## [0.23.18]

### Features

- Added CC recipients and node reminders for approvals
- Added approval workflow progress tracking

### Performance

- Improved approval notifications and node status refresh logic
- Improved task status sync efficiency

### Bug Fixes

- Fixed abnormal approval progress and stuck workflow nodes

## [0.22.81]

### Features

- Added project member statistics and activity reports
- Added export for member task completion reports

### Performance

- Improved statistics calculation and pagination performance
- Improved report display and export logic

### Bug Fixes

- Fixed duplicate report data and export failures

## [0.22.35]

### Features

- Added file tag categorization and color markers
- Added in-folder search and sorting

### Performance

- Improved file indexing and cache read performance
- Improved tag filtering speed

### Bug Fixes

- Fixed unsynced file tags and sorting errors

## [0.21.97]

### Features

- Added a mobile task notification center
- Added notifications for task comments and message replies

### Performance

- Reduced notification push latency and improved cross-device sync
- Improved background runtime performance and battery efficiency

### Bug Fixes

- Fixed duplicate message notifications and tasks not being marked as read

## [0.21.43]

### Features

- Added file history viewing and version rollback
- Added switching between historical versions in file preview

### Performance

- Improved file loading performance and version history storage logic
- Improved preview caching and reduced loading latency

### Bug Fixes

- Fixed an issue where file content failed to update after rolling back

## [0.20.88]

### Features

- Added AI assistant recommendations
- Added context-aware smart suggestions for next actions

### Performance

- Improved AI invocation efficiency and model response time
- Improved smart suggestion display logic

### Bug Fixes

- Fixed AI response lag and duplicate requests

## [0.20.44]

### Features

- Added message recall time limits and admin controls
- Added team-wide global message restriction policies

### Performance

- Improved message sync speed and recall mechanism
- Improved server-side message cleanup strategy

### Bug Fixes

- Fixed missing recall notices and leftover cache after recalling a message

## [0.20.5]

### Features

- Initial release of core modules: Messaging, Task Management, and File Center
- Added basic team collaboration, chat, and task assignment
- Added initial sync between desktop and mobile apps

### Performance

- Optimized data structures and API response speed
- Improved UI loading experience and message stream stability

### Bug Fixes

- Fixed known task sync and login issues from the initial release

## [0.19.92]

### Features

- Added project import and export to support data migration from other systems
- Added batch editing and status toggling for task checklists
- Added custom task reminder times and recurrence intervals

### Performance

- Improved task query speed and filter response time
- Improved data validation logic during project import

### Bug Fixes

- Fixed missing fields after importing tasks
- Fixed export file formatting errors and duplicate items

## [0.19.51]

### Features

- Added message quoting to reference past messages directly in chat
- Added emoji reactions and quick replies
- Added project tag filtering and task categorization statistics

### Performance

- Improved message loading performance and rendering smoothness
- Improved emoji picker and input responsiveness

### Bug Fixes

- Fixed quoted message misalignment and unresponsive clicks

## [0.18.76]

### Features

- Added approval recall and resubmission
- Added custom approval nodes and dynamic condition settings

### Performance

- Improved approval node loading and form validation performance
- Improved the mobile approval experience

### Bug Fixes

- Fixed abnormal approval records and stuck workflows

## [0.18.25]

### Features

- Added message search filters by sender, type, and time
- Added voice message-to-text transcription

### Performance

- Improved search index building and speech recognition performance
- Improved message caching and cross-device sync logic

### Bug Fixes

- Fixed voice-to-text delays and incomplete transcriptions

## [0.17.88]

### Features

- Added message recall notifications
- Added automatic project backup and restore

### Performance

- Improved task log and backup file generation speed
- Improved crash recovery and database sync mechanisms

### Bug Fixes

- Fixed leftover message content displayed after recall

## [0.16.72]

### Features

- Added AI smart translation supporting bidirectional Chinese–English translation
- Added online file editing and saving

### Performance

- Improved translation response time and file saving speed
- Improved multi-language display compatibility

### Bug Fixes

- Fixed file editing conflicts and inaccurate translation results

## [0.15.47]

### Features

- Added project access control
- Added custom roles and tiered member permissions

### Performance

- Improved permission validation logic and reduced request latency
- Improved access control during team collaboration

### Bug Fixes

- Fixed an issue where permission errors prevented access to tasks

## [0.14.88]

### Features

- Added color-coded task priority tags
- Added quick project switching

### Performance

- Improved project loading times and tag rendering performance

### Bug Fixes

- Fixed incorrect task sorting and abnormal priority display

## [0.13.60]

### Features

- Added a work calendar view
- Added drag-and-drop task rescheduling

### Performance

- Improved calendar rendering performance and date sync mechanism

### Bug Fixes

- Fixed calendar layout misalignment and sluggish drag-and-drop

## [0.12.32]

### Features

- Added file comment sections and multi-file preview
- Added task `@` mention notifications

### Performance

- Improved comment loading and task reminder push delivery
- Improved parallel loading performance for multiple files

### Bug Fixes

- Fixed lost `@` mention targets on tasks and unrefreshed comments

## [0.11.95]

### Features

- Added desktop message notification popups
- Added user online status indicators

### Performance

- Improved message push and status sync speeds
- Improved desktop system tray icon logic

### Bug Fixes

- Fixed missing notifications and delayed status updates

## [0.10.80]

### Features

- Added mobile file upload and task creation
- Added drag-and-drop file sending in chat windows

### Performance

- Improved upload speeds and mobile user experience
- Improved resumable upload handling

### Bug Fixes

- Fixed upload progress bar glitches and task save failures

## [0.9.42]

### Features

- Added group chat with support for creating, joining, and disbanding groups
- Added group announcements and `@all` mentions

### Performance

- Improved message sync mechanisms and group message loading speed
- Improved responsiveness in the group management UI

### Bug Fixes

- Fixed group announcement display errors and member sync delays

## [0.8.31]

### Features

- Added task templates and task duplication
- Added task tag filtering and statistics

### Performance

- Improved template loading and task creation speed

### Bug Fixes

- Fixed missing template fields and incomplete tag display

## [0.7.58]

### Features

- Added project member invitations
- Added support for both email and link invitations

### Performance

- Improved team member sync and invitation verification speed

### Bug Fixes

- Fixed expired/broken invitation links and unupdated member info

## [0.6.27]

### Features

- Added the File Center module
- Added file upload, download, and online preview

### Performance

- Improved file transfer speeds and caching strategy

### Bug Fixes

- Fixed file upload failures and preview lag

## [0.5.43]

### Features

- Added task comments
- Added support for replies, emojis, and quoted messages

### Performance

- Improved comment loading speed and message display logic

### Bug Fixes

- Fixed unsynced comments and message misalignment

## [0.4.22]

### Features

- Added user profile editing and avatar upload
- Added multi-device login sync

### Performance

- Improved profile loading and avatar upload speeds

### Bug Fixes

- Fixed avatar cropping and upload errors

## [0.3.71]

### Features

- Added the System Settings module
- Added theme switching and notification preferences

### Performance

- Improved settings page loading and saving speeds

### Bug Fixes

- Fixed an issue where notification toggles did not take effect

## [0.2.10]

### Features

- Added the Tasks module and file upload support
- Added message notifications and basic chat

### Performance

- Improved task saving and file sync mechanisms

### Bug Fixes

- Fixed issues where tasks failed to save and files failed to upload

## [0.1.0]

### Features

- Initial release 🎉
- Added basic task management, chat, and file transfer
- Provided a synchronized experience across desktop and mobile
