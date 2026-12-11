// YAOYOROZU アプリの接続先（開発用プロジェクト「やあよよず」）
// anonKey は公開してよい鍵（権限は RLS と関数で制限している）。service_role の鍵はここに書かない
window.YZ_CONFIG = {
  url: 'https://kvddqfilstncsnnggbhc.supabase.co',
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt2ZGRxZmlsc3RuY3NubmdnYmhjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5Mzg0MzQsImV4cCI6MjExMjUxNDQzNH0.nSCqABHYz4tm8EPvvOFClxtaBUC1eD60NuAwcX5u7CE',
  // いたずら防止（Cloudflare Turnstile）のサイトキー。公開してよい値（秘密キーは Supabase の Attack Protection にだけ入れる）
  turnstileSiteKey: '0x4AAAAAAGqW1vejPuv4rR3_'
};
