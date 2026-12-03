<script setup lang="ts">
/**
 * 桌面 MCP 服务器说明（命令 mcp.helper，用户菜单"启用桌面 MCP 服务器"打开）：服务地址、各 AI 工具的接入配置、对话示例
 * 底部"关闭 MCP 服务器"停掉服务器并关闭
 */
import {computed, onScopeDispose, ref} from 'vue'
import {copyText} from '@/app/copy'
import {$L} from '@/i18n'
import {registerCommand} from '@/shell/commands'
import DooAlert from '@/ui/DooAlert.vue'
import DooButton from '@/ui/DooButton.vue'
import DooModal from '@/ui/DooModal.vue'
import DooTabPane from '@/ui/DooTabPane.vue'
import DooTabs from '@/ui/DooTabs.vue'
import {MCP_SERVER_URL, mcpRunning, setMcpRunning} from './mcp-server'

interface ConfigTab {
    name: string
    label: string
    hint: string
    /** 配置文件路径（提示下方逐行显示） */
    paths?: string[]
    code: string
    /** 第二段配置（"其他"里的通用 JSON） */
    extra?: {hint: string, code: string}
}

const open = ref(false)
const tab = ref('claude-code')

onScopeDispose(registerCommand('mcp.helper', () => {
    open.value = true
}))

const json = (value: unknown) => JSON.stringify(value, null, 2)
const url = MCP_SERVER_URL

const tabs = computed<ConfigTab[]>(() => [
    {name: 'claude-code', label: 'Claude Code', hint: $L('在终端运行以下命令'), code: `claude mcp add --transport http DooTask ${url}`},
    {name: 'codex', label: 'Codex', hint: $L('编辑 TOML 配置文件'), code: `[mcp_servers.DooTask]\nurl = "${url}"`},
    {name: 'cursor', label: 'Cursor', hint: $L('编辑配置文件'), paths: ['~/.cursor/mcp.json'], code: json({mcpServers: {DooTask: {url}}})},
    {name: 'vscode', label: 'VS Code', hint: $L('编辑配置文件'), paths: ['settings.json'], code: json({mcp: {servers: {DooTask: {type: 'http', url}}}})},
    {
        name: 'claude-desktop',
        label: 'Claude Desktop',
        hint: $L('编辑配置文件'),
        paths: ['macOS: ~/Library/Application Support/Claude/claude_desktop_config.json', 'Windows: %APPDATA%\\Claude\\claude_desktop_config.json'],
        code: json({mcpServers: {DooTask: {type: 'streamable-http', url}}}),
    },
    {name: 'windsurf', label: 'Windsurf', hint: $L('编辑 MCP 配置文件'), code: json({mcpServers: {DooTask: {serverUrl: url}}})},
    {name: 'kiro', label: 'Kiro', hint: $L('通过 Kiro > MCP Servers > Add 添加，或编辑配置文件'), code: json({mcpServers: {DooTask: {type: 'streamable-http', url}}})},
    {name: 'trae', label: 'Trae', hint: $L('手动添加 JSON 配置'), code: json({mcpServers: {DooTask: {url}}})},
    {name: 'antigravity', label: 'Antigravity', hint: $L('编辑 MCP 配置文件'), code: json({mcpServers: {DooTask: {serverUrl: url}}})},
    {name: 'opencode', label: 'Opencode', hint: $L('编辑配置文件中的 mcp 字段'), code: json({mcp: {DooTask: {type: 'remote', url, enabled: true}}})},
    {
        name: 'other',
        label: $L('其他'),
        hint: $L('对于其他支持 MCP 的工具，只需在配置中添加以下服务地址即可'),
        code: url,
        extra: {hint: $L('通用 JSON 配置格式'), code: json({mcpServers: {DooTask: {url}}})},
    },
])

const examples = computed(() => [
    {title: $L('任务管理'), items: [
        $L('我今天有哪些任务？'),
        $L('本周还有多少未完成的任务？'),
        $L('帮我把任务“修复登录bug”标记完成'),
        $L('创建一个任务：设计用户中心页面'),
        $L('给任务添加子任务：编写单元测试'),
        $L('把任务截止时间改为下周五'),
    ]},
    {title: $L('项目查询'), items: [
        $L('我参与了哪些项目？'),
        $L('电商项目目前进展如何？'),
        $L('项目里还有多少未完成任务？'),
        $L('项目成员有哪些人？'),
    ]},
    {title: $L('工作汇报'), items: [
        $L('帮我生成今天的日报'),
        $L('帮我写本周周报'),
        $L('我上周提交过周报吗？'),
        $L('张三上个月的周报情况怎么样？'),
    ]},
    {title: $L('团队协作'), items: [
        $L('发消息给张三：明天会议改到下午3点'),
        $L('搜索关于“接口设计”的聊天记录'),
        $L('帮我找一下李四的联系方式'),
    ]},
    {title: $L('文件查找'), items: [
        $L('帮我找一下需求文档'),
        $L('我的文件列表有哪些？'),
        $L('这个任务有哪些附件？'),
    ]},
])

function stopServer() {
    if (mcpRunning.value) {
        setMcpRunning(false)
    }
    open.value = false
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('桌面 MCP 服务器')" :width="700">
        <DooAlert type="success" show-icon>
            {{ $L('MCP 服务器已启动成功！') }}
            <template #desc>
                {{ $L('服务地址') }}: <code class="rounded-sm bg-fill px-1.5 py-0.5 font-mono text-warning-text">{{ url }}</code>
            </template>
        </DooAlert>

        <section class="mt-5">
            <h3 class="mb-3 font-semibold text-text">{{ $L('接入配置') }}</h3>
            <p class="mb-2.5 leading-relaxed text-text-2">{{ $L('选择你的 AI 工具，复制对应配置') }}:</p>
            <DooTabs v-model="tab">
                <DooTabPane v-for="item in tabs" :key="item.name" :name="item.name" :label="item.label">
                    <p class="my-2 text-text-2">
                        {{ item.hint }}:
                        <code v-if="item.paths?.length === 1" class="rounded-sm bg-fill px-1.5 py-0.5 font-mono">{{ item.paths[0] }}</code>
                    </p>
                    <template v-if="item.paths && item.paths.length > 1">
                        <code v-for="path in item.paths" :key="path" class="mt-1 block font-mono text-text-3">{{ path }}</code>
                    </template>
                    <div class="relative my-2 rounded-sm border border-border bg-fill py-3 pr-[70px] pl-3">
                        <pre class="m-0 overflow-x-auto font-mono text-[13px] leading-normal break-all whitespace-pre-wrap text-text">{{ item.code }}</pre>
                        <DooButton size="small" class="absolute top-2 right-2" @click="copyText(item.code)">{{ $L('复制') }}</DooButton>
                    </div>
                    <template v-if="item.extra">
                        <p class="mt-4 border-t border-dashed border-separator pt-3 text-text-2">{{ item.extra.hint }}:</p>
                        <div class="relative my-2 rounded-sm border border-border bg-fill py-3 pr-[70px] pl-3">
                            <pre class="m-0 overflow-x-auto font-mono text-[13px] leading-normal break-all whitespace-pre-wrap text-text">{{ item.extra.code }}</pre>
                            <DooButton size="small" class="absolute top-2 right-2" @click="copyText(item.extra.code)">{{ $L('复制') }}</DooButton>
                        </div>
                    </template>
                </DooTabPane>
            </DooTabs>
        </section>

        <section class="mt-5">
            <h3 class="mb-3 font-semibold text-text">{{ $L('使用示例') }}</h3>
            <p class="mb-2.5 leading-relaxed text-text-2">{{ $L('配置生效后，即可通过自然语言与 AI 对话操作 DooTask') }}:</p>
            <div v-for="group in examples" :key="group.title" class="mt-4 first:mt-3">
                <h4 class="mb-2 border-l-3 border-info pl-2 font-semibold text-text-2">{{ group.title }}</h4>
                <ul class="list-disc pl-5 marker:text-info">
                    <li v-for="text in group.items" :key="text" class="my-1.5 leading-relaxed text-text-2">“{{ text }}”</li>
                </ul>
            </div>
        </section>

        <template #footer>
            <DooButton @click="stopServer">{{ $L('关闭 MCP 服务器') }}</DooButton>
            <DooButton type="primary" @click="open = false">{{ $L('我知道了') }}</DooButton>
        </template>
    </DooModal>
</template>
