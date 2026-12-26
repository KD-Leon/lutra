import type auth from "../en/auth";

export default {
	signOut: "退出登录",
	localUser: "本地用户",
	offlineUser: "离线",
	addPasskey: "添加通行密钥",
	myDevice: "我的设备",
	passkeyAuthFailed: "通行密钥验证失败",
	signInWithPasskey: "使用通行密钥登录",
	moreSignInOptions: "更多登录方式",
	banner: {
		message: "无法登录，应用目前无法连接你的账户。",
		retry: "重试",
	},
	mobile: {
		tagline: "你的文档在所有设备上同步。登录或创建账户以继续。",
		continueInBrowser: "请在浏览器中继续…",
		getStarted: "开始使用",
		browserHint: "请在浏览器中完成登录，完成后会自动返回这里。",
		startFailed: "无法启动通行密钥登录。",
	},
	passkey: {
		loading: "加载中…",
		signingIn: "正在登录…",
		successReturning: "登录成功，正在返回 Lutra…",
		signedInClose: "已登录，可以关闭此标签页。",
		signInToContinue: "登录以继续",
		signInFailed: "通行密钥登录失败。",
		createTokenFailed: "无法创建登录令牌",
		tryAgain: "重试",
		continueWithGoogle: "使用 Google 继续",
		continueWithGitHub: "使用 GitHub 继续",
	},
} satisfies typeof auth;
