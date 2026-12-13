import { request, type AuthStatus } from './api'

export async function fetchAuthStatus(): Promise<AuthStatus> {
  return request<AuthStatus>('auth/status')
}

export async function passkey(purpose: 'first' | 'login' | 'add', password?: string) {
  const { browserSupportsWebAuthn, startAuthentication, startRegistration } =
    await import('@simplewebauthn/browser')
  if (!browserSupportsWebAuthn()) throw new Error('请在支持通行密钥的系统浏览器中打开此页')
  const response =
    purpose === 'login'
      ? await startAuthentication({
          optionsJSON: await request('auth/options', 'POST', { purpose }),
        })
      : await startRegistration({
          optionsJSON: await request('auth/options', 'POST', { purpose, password }),
        })
  await request('auth/verify', 'POST', response)
}
export function describeAuthError(e: unknown) {
  if (e instanceof Error) {
    if (e.name === 'NotAllowedError') return '已取消或验证超时，请再试一次'
    if (e.name === 'InvalidStateError') return '此设备已保存密钥，请改用另一台设备或安全密钥'
    if (e.name === 'SecurityError') return '请使用厨房的正式域名或 localhost'
    return e.message
  }
  return '验证失败，请重试'
}
