import { describe, expect, it } from 'vitest'
import { checkType, fitSize } from './image'

describe('image', () => {
  it('reduz mantendo a proporção e nunca aumenta', () => {
    expect(fitSize(4000, 3000)).toEqual({ w: 1600, h: 1200 })
    expect(fitSize(3000, 4000)).toEqual({ w: 1200, h: 1600 })
    expect(fitSize(800, 600)).toEqual({ w: 800, h: 600 })
  })
  it('aceita só PNG, JPEG e PDF até 2 MB', () => {
    expect(checkType({ type: 'image/png', size: 9e6, name: 'a.png' })).toBeNull()
    expect(checkType({ type: 'application/pdf', size: 1000, name: 'a.pdf' })).toBeNull()
    expect(checkType({ type: 'application/pdf', size: 3 * 1024 * 1024, name: 'a.pdf' })).toContain('2 MB')
    expect(checkType({ type: 'application/zip', size: 10, name: 'a.zip' })).toContain('PNG, JPEG ou PDF')
    expect(checkType({ type: 'image/gif', size: 10, name: 'a.gif' })).toContain('PNG, JPEG ou PDF')
  })
})
