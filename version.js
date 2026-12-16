// 앱 버전 표시. HTML에 적힌 값은 처음 보일 값이고, GitHub 최신 릴리스 태그로 바꿔 넣는다(새 릴리스를 내도 사이트를 안 고쳐도 됨).
// 못 읽으면(오프라인, 시간당 60번 제한) 적힌 값이 그대로 남는다. 탭을 닫을 때까지 기억해 페이지마다 다시 묻지 않는다.
document.querySelectorAll('[data-ver]').forEach(function (e) {
  var repo = e.dataset.ver, key = 'ver-' + repo, saved = null;
  try { saved = sessionStorage.getItem(key); } catch (x) {}
  if (saved) { e.textContent = saved; return; }
  fetch('https://api.github.com/repos/rkd-xowns/' + repo + '/releases/latest')
    .then(function (r) { return r.ok ? r.json() : {}; })
    .then(function (r) {
      if (!r.tag_name) return;
      e.textContent = r.tag_name;
      try { sessionStorage.setItem(key, r.tag_name); } catch (x) {}
    }).catch(function () {});
});
