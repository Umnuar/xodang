(function () {
    try {
        var stored = localStorage.getItem('darkMode');
        var isDark = stored !== null
            ? stored === 'true'
            : Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
        if (isDark) {
            document.documentElement.classList.add('dark-mode');
            document.documentElement.classList.remove('light-mode');
        } else {
            document.documentElement.classList.remove('dark-mode');
            document.documentElement.classList.add('light-mode');
        }
        var themeMeta = document.querySelector('meta[name="theme-color"]');
        if (themeMeta) {
            themeMeta.setAttribute('content', isDark ? '#0f1012' : '#1e7e48');
        }
        if (isDark && document.body) {
            document.body.classList.add('dark-mode');
        } else if (isDark) {
            document.addEventListener('DOMContentLoaded', function () {
                if (document.body) {
                    document.body.classList.add('dark-mode');
                }
            }, { once: true });
        }
    } catch (_e) {
    }
})();
