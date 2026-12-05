(function () {
    try {
        var storedTheme = localStorage.getItem('darkMode');
        var prefersDark = Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
        var useDark = storedTheme !== null ? storedTheme === 'true' : prefersDark;
        if (!useDark) {
            document.documentElement.classList.add('light-mode');
        }
    } catch (_e) {
    }

    var statusIndicator = document.getElementById('statusIndicator');
    var onlineStatus = document.getElementById('onlineStatus');
    var toastRegion = document.getElementById('offlineToastRegion');
    var reloadTimeoutId = null;

    function createIconSvg(kind) {
        var ns = 'http://www.w3.org/2000/svg';
        var svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('class', 'offline-svg-icon');
        svg.setAttribute('width', kind === 'install' ? '16' : '18');
        svg.setAttribute('height', kind === 'install' ? '16' : '18');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');

        if (kind === 'success') {
            var p1 = document.createElementNS(ns, 'path');
            p1.setAttribute('d', 'M22 11.08V12a10 10 0 1 1-5.93-9.14');
            var pl1 = document.createElementNS(ns, 'polyline');
            pl1.setAttribute('points', '22 4 12 14.01 9 11.01');
            svg.appendChild(p1);
            svg.appendChild(pl1);
            return svg;
        }

        if (kind === 'install') {
            var p2 = document.createElementNS(ns, 'path');
            p2.setAttribute('d', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4');
            var pl2 = document.createElementNS(ns, 'polyline');
            pl2.setAttribute('points', '7 10 12 15 17 10');
            var ln = document.createElementNS(ns, 'line');
            ln.setAttribute('x1', '12');
            ln.setAttribute('x2', '12');
            ln.setAttribute('y1', '15');
            ln.setAttribute('y2', '3');
            svg.appendChild(p2);
            svg.appendChild(pl2);
            svg.appendChild(ln);
            return svg;
        }

        var c = document.createElementNS(ns, 'circle');
        c.setAttribute('cx', '12');
        c.setAttribute('cy', '12');
        c.setAttribute('r', '10');
        var l1 = document.createElementNS(ns, 'line');
        l1.setAttribute('x1', '12');
        l1.setAttribute('x2', '12');
        l1.setAttribute('y1', '8');
        l1.setAttribute('y2', '12');
        var l2 = document.createElementNS(ns, 'line');
        l2.setAttribute('x1', '12');
        l2.setAttribute('x2', '12.01');
        l2.setAttribute('y1', '16');
        l2.setAttribute('y2', '16');
        svg.appendChild(c);
        svg.appendChild(l1);
        svg.appendChild(l2);
        return svg;
    }

    function showNotification(message, type) {
        var toast = document.createElement('div');
        var validType = type === 'success' || type === 'info' || type === 'warning' || type === 'error' ? type : 'info';
        toast.className = 'offline-toast ' + validType;
        toast.setAttribute('role', 'status');

        toast.appendChild(createIconSvg(validType === 'success' ? 'success' : 'info'));
        var textSpan = document.createElement('span');
        textSpan.textContent = message;
        toast.appendChild(textSpan);

        (toastRegion || document.body).appendChild(toast);

        setTimeout(function () {
            toast.style.animation = 'slideOut 0.3s ease forwards';
            setTimeout(function () {
                toast.remove();
            }, 300);
        }, 3000);
    }

    function updateOnlineStatus() {
        var container = document.querySelector('.container');
        if (navigator.onLine) {
            if (statusIndicator) statusIndicator.style.display = 'none';
            if (onlineStatus) onlineStatus.style.display = 'flex';

            if (container && !container.querySelector('.spinner')) {
                var spinner = document.createElement('div');
                spinner.className = 'spinner';
                spinner.setAttribute('aria-label', 'Đang tải lại ứng dụng');
                container.insertBefore(spinner, document.querySelector('.actions'));
            }

            if (!window.location.search.includes('preview') && reloadTimeoutId === null) {
                reloadTimeoutId = setTimeout(function () {
                    window.location.href = './';
                }, 3000);
            }

            showNotification('Đã kết nối lại! Ứng dụng sẽ tự động tải lại...', 'success');
        } else {
            if (statusIndicator) statusIndicator.style.display = 'flex';
            if (onlineStatus) onlineStatus.style.display = 'none';
            if (container) {
                var existingSpinner = container.querySelector('.spinner');
                if (existingSpinner) {
                    existingSpinner.remove();
                }
            }
            if (reloadTimeoutId !== null) {
                clearTimeout(reloadTimeoutId);
                reloadTimeoutId = null;
            }
        }
    }

    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);

    var retryBtn = document.getElementById('btnRetryConnection');
    if (retryBtn) {
        retryBtn.addEventListener('click', function () {
            window.location.reload();
        });
    }
    var backBtn = document.getElementById('btnHistoryBack');
    if (backBtn) {
        backBtn.addEventListener('click', function () {
            window.history.back();
        });
    }
    var homeBtn = document.getElementById('btnGoOfflineHome');
    if (homeBtn) {
        homeBtn.addEventListener('click', function () {
            window.location.href = './';
        });
    }

    updateOnlineStatus();

    setInterval(function () {
        if (!navigator.onLine) {
            fetch('./?ping=' + Date.now(), {
                method: 'HEAD',
                mode: 'no-cors',
                cache: 'no-cache'
            }).then(function () {
                updateOnlineStatus();
            }).catch(function () {
            });
        }
    }, 30000);

    function onReady() {
        try {
            var isFirstVisit = !sessionStorage.getItem('offlinePageVisited');
            if (isFirstVisit) {
                sessionStorage.setItem('offlinePageVisited', 'true');
                showNotification('Mẹo: Ứng dụng sẽ tự động đồng bộ khi online trở lại', 'info');
            }
        } catch (_e) {
        }

        if ('serviceWorker' in navigator && 'BeforeInstallPromptEvent' in window) {
            var deferredPrompt = null;
            window.addEventListener('beforeinstallprompt', function (e) {
                e.preventDefault();
                deferredPrompt = e;

                var actions = document.querySelector('.actions');
                if (!actions || document.getElementById('offlineInstallBtn')) return;

                var installBtn = document.createElement('button');
                installBtn.type = 'button';
                installBtn.id = 'offlineInstallBtn';
                installBtn.className = 'btn';
                installBtn.appendChild(createIconSvg('install'));
                installBtn.appendChild(document.createTextNode(' Cài đặt ứng dụng'));
                installBtn.addEventListener('click', function () {
                    if (!deferredPrompt) return;
                    installBtn.style.display = 'none';
                    deferredPrompt.prompt();
                    deferredPrompt.userChoice.then(function (choiceResult) {
                        if (choiceResult.outcome === 'accepted') {
                            showNotification('Ứng dụng đã được cài đặt!', 'success');
                        }
                        deferredPrompt = null;
                    });
                });
                actions.appendChild(installBtn);
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', onReady);
    } else {
        onReady();
    }
})();
