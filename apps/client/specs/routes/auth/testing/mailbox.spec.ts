import { describe, expect, it } from 'vite-plus/test'
import { codeIn } from './mailbox.ts'

const mail = { subject: 'Your code', text: null, html: null }

describe('codeIn', () => {
  it('reads the text, or the subject', () => {
    expect(codeIn({ ...mail, text: 'Use 012345 to sign in.' })).toBe('012345')
    expect(codeIn({ ...mail, subject: '654321 is your code' })).toBe('654321')
  })

  it('reads HTML with no text, past its colours and attributes', () => {
    const html =
      '<style>p { color: #111111 }</style><p data-id="222222" style="color:#333333">Code: <b>444444</b></p>'
    expect(codeIn({ ...mail, html })).toBe('444444')
  })

  it('finds none in other mail', () => {
    expect(codeIn({ ...mail, text: 'Order 12345678, #123456' })).toBeNull()
  })
})
