const en = {
    preview: "Preview", source: "Source", slides: "Slides", download: "Download", fullscreen: "Full screen",
    exit: "Exit full screen", share: "Share", copied: "Link copied", previous: "Previous", next: "Next",
    error: "Could not render this file", diagram: "Could not render diagram", react: "Export a default component or define App.",
    dependency: "Unsupported import",
};
const zh: typeof en = {
    preview: "预览", source: "源码", slides: "演示", download: "下载", fullscreen: "全屏",
    exit: "退出全屏", share: "分享", copied: "已复制链接", previous: "上一页", next: "下一页",
    error: "无法预览此文件", diagram: "图表渲染失败", react: "请默认导出组件或定义 App 组件。",
    dependency: "不支持的依赖",
};
export const artifactLabels = (language: string) => language.startsWith("zh") ? zh : en;
