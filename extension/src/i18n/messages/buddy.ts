const zh = {
  idle: '已停止', starting: '連線中', responding: '正在想', listening: '聆聽中', error: '請重試', stopping: '停止中',
  previous: '上一題', retry: '重試', start: '開始', stop: '停止', summary: '家長用量', incomplete: '明細不完整，無法確認總額',
  count: '回合',
  text: '文字輸入', audio: '音訊輸入', cached: '含快取', output: '文字輸出', estimate: '估計費用',
  login: '請家長到擴充功能選項登入或重新授權。', config: '請家長核對 Chrome OAuth 用戶端、擴充功能 ID 和 Firebase 設定。',
  denied: '請家長核對帳號、信箱驗證、白名單、擴充功能來源及 App Check。',
  restricted: '這個帳號可能受監護或組織政策限制，請家長確認可用權限。',
  cancelled: 'Google 授權取消或沒有傳回憑證，請在準備好後重試。',
  disabled: '課堂尚未啟用或服務暫時無法使用。請家長確認伺服器設定。',
  model: '請家長確認模型權限或 API 設定。', limit: '已達請求或額度上限，請稍後再試。',
  network: '連線中斷，請檢查網路後重試。', expired: '連線憑證已過期，請重試。',
  gesture: '請在原分頁按開始，若仍無法擷取請再點工具列圖示。', sound: '已停止擷取，請確認原音後重試。',
  site: '請在 NativeCamp 課堂分頁點工具列圖示。', options: '家長設定', signIn: '使用 Google 登入',
  signOut: '登出', renew: '重新授權', signed: '已登入，上課權限會在開始時確認。', out: '尚未登入',
  privacy: '開始後，分頁聲音（含教材、回音與可能的個資）會直接傳給 OpenAI，另計 API 費用。請先確認 ZDR、平台許可與老師同意。按停止或關閉側欄即可中止。',
  syntheticPrivacy: '付費測試只將內建的合成問句傳給 OpenAI，不擷取分頁或麥克風聲音。每次開始都可能產生 API 費用。按停止或關閉側欄即可中止。',
  profile: 'Chrome 可能使用同步或第一個 Google 帳號。帳號錯誤時請登出並切換到正確的 Chrome 個人資料。',
  test: '付費合成測試', export: '下載評分表',
  wait: '正在確認登入狀態', active: '請在課堂分頁點工具列圖示。', fixture: '請在本機 API 版本頁點工具列圖示。',
}
const en: Record<keyof typeof zh, string> = {
  idle: 'Stopped', starting: 'Connecting', responding: 'Thinking', listening: 'Listening', error: 'Try again', stopping: 'Stopping',
  previous: 'Previous question', retry: 'Retry', start: 'Start', stop: 'Stop', summary: 'Parent usage', incomplete: 'Incomplete usage. Total unknown.',
  count: 'Turns',
  text: 'Text in', audio: 'Audio in', cached: 'cached', output: 'Text out', estimate: 'Estimate',
  login: 'Ask a parent to sign in or reauthorize in extension options.', config: 'Check Chrome OAuth client, extension ID and Firebase settings.',
  denied: 'Check account, verified email, allow-list, extension origin and App Check.',
  restricted: 'Check supervised account or organization restrictions with a parent.',
  cancelled: 'Google authorization cancelled or missing. Retry when ready.',
  disabled: 'Lessons are disabled or unavailable. Check server settings.', model: 'Check model access and API settings.',
  limit: 'Quota or rate limit reached. Try later.', network: 'Connection lost. Check the network and retry.',
  expired: 'Session credential expired. Retry.', gesture: 'Press Start on the original tab or click the toolbar icon again.',
  sound: 'Capture stopped. Check playback and retry.', site: 'Click the toolbar icon on a NativeCamp lesson tab.',
  options: 'Parent settings', signIn: 'Sign in with Google', signOut: 'Sign out', renew: 'Reauthorize',
  signed: 'Signed in. Permission is checked at lesson start.', out: 'Signed out',
  privacy: 'Tab audio including materials, echoes and possible personal data goes directly to OpenAI. API charges apply. Confirm ZDR, platform permission and teacher consent first. Stop or close the panel to end.',
  syntheticPrivacy: 'This paid test sends only built-in synthetic questions to OpenAI. It does not capture tab or microphone audio. API charges may apply each time you start. Stop or close the panel to end.',
  profile: 'Chrome may use the sync or first Google account. If incorrect, sign out and switch Chrome profiles.',
  test: 'Paid synthetic test', export: 'Download score sheet',
  wait: 'Checking sign-in', active: 'Click the toolbar icon on a lesson tab.', fixture: 'Click the toolbar icon on the local API version page.',
}
export const m = navigator.language.startsWith('zh') ? zh : en
export function explanation(reason: string) {
  if (reason === 'site' && __SYNTHETIC__) return m.fixture
  return Object.hasOwn(m, reason) ? m[reason as keyof typeof zh] : m.network
}
