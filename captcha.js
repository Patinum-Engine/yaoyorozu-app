// 人間かどうかの確認（Cloudflare Turnstile）
// config.js の YZ_CONFIG.turnstileSiteKey があるときだけ動く。ないときは確認なし（undefined を返す）
// Supabase の「Attack Protection」で CAPTCHA を有効にすると、ログイン・登録のたびにこの確認の結果（トークン）が必要になる
(function () {
  let loading = null;
  function load() {
    if (window.turnstile) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true; s.onload = () => res(); s.onerror = () => rej(new Error('確認の仕組みを読み込めませんでした。通信を確かめてください'));
      document.head.appendChild(s);
    });
    return loading;
  }
  // 確認の箱を画面の下に出し、確認が済んだらトークンを返す（多くの場合は自動で済む）
  window.yzCaptcha = async function () {
    const key = window.YZ_CONFIG && window.YZ_CONFIG.turnstileSiteKey;
    if (!key) return undefined;
    await load();
    let box = document.getElementById('yz-captcha');
    if (!box) {
      box = document.createElement('div'); box.id = 'yz-captcha';
      box.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:50;background:#fff;border:2px solid #1d1a22;border-radius:14px;padding:10px;box-shadow:0 6px 0 #1d1a22;text-align:center;font:13px/1.5 "Zen Maru Gothic",sans-serif;color:#1d1a22';
      document.body.appendChild(box);
    }
    box.innerHTML = '<div style="margin-bottom:6px">いたずら防止の確認をしています…</div><div id="yz-captcha-w"></div>';
    box.style.display = 'block';
    try {
      return await new Promise((res, rej) => {
        window.turnstile.render('#yz-captcha-w', {
          sitekey: key, language: 'ja', appearance: 'interaction-only',
          callback: (t) => res(t),
          'error-callback': () => rej(new Error('確認がうまくいきませんでした。もう一度お試しください')),
          'expired-callback': () => rej(new Error('確認の時間が切れました。もう一度お試しください'))
        });
      });
    } finally {
      box.style.display = 'none'; box.innerHTML = '';
    }
  };
})();
