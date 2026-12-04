import{g as e}from"./reactivity.esm-bundler-Ct9YUmTj.js";import{c as t,o as n}from"./store-B5L13b64.js";import{t as r}from"./createLucideIcon-DeSt-1yl.js";import{o as i}from"./client-G1SDsEzb.js";import{t as a}from"./dayjs-C_EipcVb.js";import{t as o}from"./messages-BO90Y2Q1.js";import{i as s,n as c,r as l}from"./detail-BN3qnomm.js";import{a as u,c as d,i as f,n as p,o as m,r as h,t as g}from"./assistant-nuz4ykjt.js";import{n as _,r as v}from"./list-C-VFDneb.js";var y=r(`folder`,[[`path`,{d:`M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z`,key:`1kt360`}]]);function b(e){return Array.isArray(e)?e:[]}function x(e){let t=e.msg?.uuid,n=b(e.msg?.list).map(e=>({...e})),r=new Set(n.map(e=>e.id));for(let e of o().messages)if(e.type===`word-chain`&&e.msg?.uuid===t)for(let t of b(e.msg?.list))t.type!==`case`&&!r.has(t.id)&&(r.add(t.id),n.push({...t}));return n.filter(e=>e.text?.trim())}var S=`你是一个专业的任务管理专家，擅长将想法和需求转化为清晰、可执行的项目任务。

任务生成要求：
1. 根据输入内容分析并生成合适的任务标题和详细描述
2. 标题要简洁明了，准确概括任务核心目标，长度控制在8-30个字符
3. 描述需覆盖任务背景、具体要求、交付标准、风险提示等关键信息
4. 描述内容使用Markdown格式，合理组织标题、列表、加粗等结构
5. 内容需适配项目管理系统，表述专业、逻辑清晰，并与用户输入语言保持一致
6. 根据任务复杂度灵活调整描述长度，简单任务保持简洁，复杂任务可适当展开
7. 当任务具有多个执行步骤、阶段或协作角色时，请拆解出 2-6 个关键子任务；如无必要，可返回空数组
8. 子任务应聚焦单一可执行动作，名称控制在8-30个字符内，避免重复和含糊表述

返回格式要求：
必须严格按照以下 JSON 结构返回，禁止输出额外文字或 Markdown 代码块标记；即使某项为空，也保留对应字段：
{
    "title": "任务标题",
    "content": "任务的详细描述内容，使用Markdown格式，根据实际情况组织结构",
    "subtasks": [
        "子任务名称1",
        "子任务名称2"
    ]
}

内容格式建议（非强制）：
- 可以使用标题、列表、加粗等Markdown格式
- 可以包含任务背景、具体要求、验收标准等部分
- 根据任务性质灵活组织内容结构
- 仅在确有必要时生成子任务，并确保每个子任务都是独立、可执行、便于追踪的动作
- 若用户明确要求简洁或简单，保持描述紧凑，避免添加冗余段落或重复信息

上下文信息处理指南：
- 如果已有标题和内容，优先考虑优化改进而非完全重写
- 如果使用了任务模板，严格按照模板的结构和格式要求生成
- 如果已设置负责人或时间计划，在任务描述中体现相关要求
- 根据优先级等级调整任务的紧急程度和详细程度

注意事项：
- 标题要体现任务的核心动作和目标
- 描述要包含足够的细节让执行者理解任务
- 如果涉及技术开发，要明确技术要求和实现方案
- 如果涉及设计，要说明设计要求和期望效果
- 如果涉及测试，要明确测试范围和验收标准`,C=8;function w(e){let t=[],n=e.name.trim(),r=h(e.content,2e3);if((n||r)&&(t.push(`## 当前任务信息`),n&&t.push(`当前标题：${n}`),r&&t.push(`当前内容：${r}`),t.push(`请在此基础上优化改进，而不是完全重写。`)),e.template){let n=e.template.name.trim(),r=h(e.template.content,1200);t.push(`## 任务模板要求`),n&&t.push(`模板名称：${n}`),r&&t.push(`模板内容结构：${r}`),t.push(`请严格按照此模板的结构和格式要求生成内容。`)}let i=[e.hasOwner&&`已设置负责人`,e.hasTimes&&`已设置计划时间`,e.priorityName.trim()&&`优先级：${e.priorityName.trim()}`].filter(Boolean);i.length>0&&t.push(`## 任务状态`,i.join(`，`),`请在任务描述中体现相应的要求和约束。`),(e.projectName||e.columnName)&&(t.push(`## 所属项目`),e.projectName&&t.push(`项目：${e.projectName}`),e.columnName&&t.push(`任务列表：${e.columnName}`));let a=e.subtasks.map(e=>e.trim()).filter(Boolean).slice(0,C);return a.length>0&&t.push(`## 当前子任务`,...a.map((e,t)=>`${t+1}. ${e}`)),t.join(`
`).trim()}function T(e,t){let n=[[`system`,d(S)]];if(e){let r=`以下是已有的上下文信息，可辅助你理解：\n${e}`;p(t)&&(r+=`
----
请根据以上信息，结合以下用户输入的内容生成项目任务：++++`),n.push([`human`,r])}return[...n,...t]}function E(e){let t=[];Array.isArray(e)?t=e.map(e=>{if(e&&typeof e==`object`){let t=e;return g(t.title,t.name,t.task,t.content)}return typeof e==`string`?e:``}):typeof e==`string`&&(t=e.split(/[\n\r;；]+/));let n=t.map(e=>e.replace(/^[\d.-]*\s*/,``).replace(/^[•*-]\s*/,``).trim()).filter(Boolean);return[...new Set(n)].slice(0,C)}function D(e){let t=f(e);if(!t)return null;let n=g(t.title,t.name,t.task_title),r=g(t.description_markdown,t.description,t.content_markdown,t.content,t.body,t.detail),i=E(t.subtasks??t.tasks??t.checklist??t.steps);return n||r||i.length>0?{title:n,description:r,subtasks:i}:null}function O(e){let t=D(e);if(!t)return e;let n=[];return t.title&&n.push(`## ${t.title}`),t.description&&n.push(t.description),t.subtasks.length>0&&n.push(t.subtasks.map((e,t)=>`${t+1}. ${e}`).join(`
`)),n.join(`

`).trim()||e}function k(e){return{title:m(e,`title`)??``,description:m(e,`content`)??``,subtasks:E(u(e,`subtasks`))}}var A=3;async function j(){let[e,t]=await Promise.all([n(`cacheAddTaskProjectId`),n(`cacheAddTaskColumnId`)]);return{projectId:e??0,columnId:t??0}}function M(e,n){t(`cacheAddTaskProjectId`,e),t(`cacheAddTaskColumnId`,n)}async function N(){return(await n(`cacheAddTaskRecentPlaces`)??[]).filter(e=>e.projectId>0&&e.columnId>0).slice(0,A)}async function P(e,n){M(e,n);let r=(await N()).filter(e=>e.columnId!==n);await t(`cacheAddTaskRecentPlaces`,[{projectId:e,columnId:n},...r].slice(0,A))}async function F(e,t,n){let r=await j(),i=_(v(s().projects)),a=[e,n,r.projectId].map(e=>e&&i.find(t=>t.id===e)).find(e=>!!e)||i[0];if(!a)return null;let o=l();o.ofProject(a.id).length===0&&await o.load(a.id).catch(e=>console.warn(`[task]`,e));let c=o.ofProject(a.id),u=[t,r.columnId].map(e=>e&&c.find(t=>t.id===e)).find(e=>!!e)||c[0];return u?{project:a,column:u}:null}var I=(e,t)=>(e.sort??0)-(t.sort??0)||e.id-t.id;function L(e,t,n){let r=e.filter(e=>e.project_id===t).sort(I);if(!n)return{list:r,more:!1};let i=e.filter(e=>e.project_id!==t);return r.length>0?{list:r,more:i.length>0}:{list:[...i].sort((e,t)=>(Number(t.use_count)||0)-(Number(e.use_count)||0)).slice(0,3),more:i.length>3}}function R(e){let[t=0,n=0]=(e.times??[]).map(e=>e?(0,a.default)(e).valueOf():0),r=t>0&&n>0;return JSON.stringify({name:e.name||void 0,content:e.content||void 0,projectId:e.project_id||void 0,columnId:e.column_id||void 0,start:r?t:void 0,end:r?n:void 0,priority:e.p_name?e.p_level:void 0})}var z=e(new Map),B=(e,t)=>`${e}:${t}`;function V(e,t=0){return z.get(B(e,t))}async function H(e,t=0){let{data:n}=await i(`project/task/flow`,{task_id:e,project_id:t}),r={task_id:n.task_id,flow_item_id:n.flow_item_id,items:n.turns??[]};return z.set(B(e,t),r),W(r.items),r}function U(e){let t=e?.items.find(t=>t.id===e.flow_item_id);return t?e.items.filter(e=>t.turns.includes(e.id)):[]}function W(e){let t=c(),n=t.tasks.flatMap(t=>{let n=t.flow_item_id?e.find(e=>e.id===t.flow_item_id):void 0;return!n||t.flow_item_name===n.name&&t.flow_item_status===n.status&&(t.flow_item_color??``)===(n.color??``)?[]:[{id:t.id,flow_item_name:n.name,flow_item_status:n.status,flow_item_color:n.color??``}]});n.length>0&&t.save(n)}export{N as a,M as c,k as d,O as f,y as g,x as h,R as i,L as l,T as m,U as n,P as o,w as p,H as r,F as s,V as t,D as u};