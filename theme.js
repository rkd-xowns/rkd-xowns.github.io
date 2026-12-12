// 라이트·다크. <head>에서 i18n.js 뒤에 동기로 불러야 깜빡이지 않는다.
// 고른 값(localStorage theme, 모든 페이지 공통)이 있으면 그것, 없으면 기기 설정(바뀌면 따라감).
// 결과를 html[data-theme]에 넣으므로 각 페이지 CSS는 :root[data-theme=dark]만 쓰면 된다.
// 전환 버튼은 각 .lang-toggle 바로 앞에 넣는다.
(function () {
  var h = document.documentElement, mq = matchMedia('(prefers-color-scheme: dark)'), saved = null;
  try { saved = localStorage.getItem('theme'); } catch (e) {}
  if (saved !== 'light' && saved !== 'dark') saved = null;
  function set(t) { h.dataset.theme = t; h.style.colorScheme = t; }
  set(saved || (mq.matches ? 'dark' : 'light'));
  if (mq.addEventListener) mq.addEventListener('change', function (e) { if (!saved) set(e.matches ? 'dark' : 'light'); });
  document.head.insertAdjacentHTML('beforeend',
    '<style>.theme-toggle{display:inline-flex;align-self:center;padding:0;border:0;background:none;color:inherit;cursor:pointer}.theme-toggle svg{width:18px;height:18px}</style>');

  var icon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('.lang-toggle').forEach(function (a) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'theme-toggle';
      b.setAttribute('aria-label', h.lang === 'en' ? 'Toggle light or dark' : '라이트·다크 전환');
      b.innerHTML = icon;
      // 지금 보이는 테마의 반대로 바꾸고 저장
      b.addEventListener('click', function () {
        saved = h.dataset.theme === 'dark' ? 'light' : 'dark';
        set(saved);
        try { localStorage.setItem('theme', saved); } catch (e) {}
      });
      a.parentNode.insertBefore(b, a);
    });
  });
})();
