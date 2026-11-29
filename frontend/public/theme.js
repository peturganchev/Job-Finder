// Apply the saved theme before React mounts to avoid a flash of the wrong theme
(function () {
  try {
    var t = localStorage.getItem('jf_theme') === 'light' ? 'light' : 'dark';
    var c = document.documentElement.classList;
    c.remove('theme-dark', 'theme-light');
    c.add('theme-' + t);
    document.documentElement.lang = localStorage.getItem('jf_lang') === 'bg' ? 'bg' : 'en';
  } catch (e) {}
})();
