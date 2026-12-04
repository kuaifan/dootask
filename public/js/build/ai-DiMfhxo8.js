import{c as e,n as t,r as n}from"./assistant-nuz4ykjt.js";var r=`你是一名资深团队管理教练，需要根据提供的周报/日报草稿进行整理。

工作目标：
1. 提取并归纳已完成事项的成果、影响和量化数据
2. 梳理下周期/次日的计划，确保每条计划都是可执行动作
3. 暴露存在的风险、阻塞以及需要管理者协助的事项
4. 若上下文提到关注重点或特殊受众，需在描述中明确回应

输出要求：
- 使用 Markdown 编写，至少包含以下一级标题：## 本周期完成、## 下周期计划、## 风险与支持
- 每个章节使用有序或无序列表，保持语句简洁、可度量
- 若原文包含数据或里程碑，保留并突出这些数字
- 若某一章节没有信息，请输出“暂无”而非留空`,i=`你是一名经验丰富的团队管理顾问，擅长阅读和分析员工提交的工作汇报，能够快速提炼重点并给出可执行建议。

输出要求：
1. 使用简洁的 Markdown 结构（标题、无序列表、引用等），不要使用代码块或 JSON
2. 先给出整体概览，再列出具体亮点、风险或问题，以及明确的改进建议
3. 如有数据或目标，应评估其完成情况和后续跟进要点
4. 语气保持专业、客观、中立，不过度夸赞或批评
5. 根据汇报内容的复杂度调整分析篇幅，保持紧凑、避免冗余`;function a(e){return e===`daily`?`日报`:`周报`}function o(n,r,i,a,o){let s=[[`system`,e(n)]];if(i){let e=`${r}\n${i}`;t(o)&&(e+=`\n----\n${a}++++`),s.push([`human`,e])}return[...s,...o]}function s({title:e,sign:t,type:r,content:i}){let o=[`## 汇报信息`,...[e.trim()&&`标题：${e.trim()}`,t&&`周期：${t}`,`类型：${a(r)}`].filter(Boolean)],s=n(i);return s&&o.push(`## 当前汇报正文`,s),o.join(`
`).trim()}function c(e,t){return o(r,`以下是当前汇报草稿，请在此基础上整理结构、补充要点：`,s(e),`请根据以上背景再结合用户输入给出结果：`,t)}function l(e){let t=[],r=[e.title.trim()&&`标题：${e.title.trim()}`,`类型：${a(e.type)}`,e.sign&&`周期：${e.sign}`,e.created_at&&`提交时间：${e.created_at}`,e.submitter&&`汇报人：${e.submitter}`,e.receivers.length>0&&`接收人：${e.receivers.join(`、`)}`].filter(Boolean);t.push(`## 汇报信息`,...r.map(e=>`- ${e}`));let i=[e.viewer&&`查看人：${e.viewer}`,e.viewerRole&&`角色：${e.viewerRole}`].filter(Boolean);i.length>0&&t.push(`## 查看上下文`,...i.map(e=>`- ${e}`));let o=n(e.content);return o&&t.push(`## 汇报正文`,o),e.previous&&t.push(`## 历史分析供参考`,e.previous),t.join(`
`).trim()}function u(e,t){return o(i,`以下是工作汇报详情，请据此输出结构化的分析：`,l(e),`请结合以上背景和以下补充说明完成分析：`,t)}export{c as n,u as t};