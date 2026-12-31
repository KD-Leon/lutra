chrome.action.onClicked.addListener(async tab => {
    try {
        const source = new URL(tab.url);
        if (!['https:', 'http:'].includes(source.protocol)) throw new Error();
        const [{ result }] = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => ({ title: document.title.slice(0, 500), text: window.getSelection().toString().trim().slice(0, 16000) }),
        });
        const hash = new URLSearchParams({ ...result, url: source.origin + source.pathname });
        await chrome.tabs.create({ url: 'https://www.lutra.stream/clip#' + hash });
        await chrome.action.setBadgeText({ tabId: tab.id, text: '' });
    } catch {
        await chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
    }
});
