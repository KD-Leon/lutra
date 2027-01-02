import type tutorials from "../en/tutorials";

export default {
    writing: "Lutra 使用指南",
    edit: "创建与编辑",
    create: "点击「新建文档」，输入标题后按回车开始写作。更改会自动保存。",
    format: "选中文字即可调整格式。另起一行输入 /，可插入标题、图片、列表、检查清单或代码块。",
    style: "点击右上角的调色盘，可更换字体和背景，或将文档移入文件夹。",
    organize: "文档管理",
    find: "在侧栏新建文件夹，按项目整理文档。点击文档顶部的星标，将常用文档加入「收藏」。",
    search: "输入标题或正文关键词查找文档。误删的文档可从「回收站」恢复。",
    share: "共享与发布",
    access: "点击「共享」，设置链接的有效期和查看、评论或编辑权限。获得公开链接的人无需注册即可查看。",
    publish: "在「发布」中创建公开页面。后续修改需点击「更新发布」才会对外显示。如需保存文件，在「导出」中选择 PDF 或 Markdown。",
    ai: "AI 接入与 Artifact",
    connect: "打开「设置 → AI 工具」，按照接入指南配置 MCP。授权时可指定文件夹，并分别控制新建、编辑和分享权限。",
    artifact: "连接后，可让 AI 整理笔记或生成 Markdown、HTML、SVG 和 React 作品。作品支持独立预览、分享和版本恢复。",
} satisfies typeof tutorials;
