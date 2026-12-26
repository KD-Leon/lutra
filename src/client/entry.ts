if (/^\/welcome\/?$/.test(location.pathname)) {
    void import("./pages/welcome");
} else {
    void import("./main");
}
