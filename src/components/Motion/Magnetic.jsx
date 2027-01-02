import { useEffect, useRef } from 'react'
import gsap from 'gsap'

/**
 * ReactBits-style magnetic hover wrapper powered by GSAP `quickTo`.
 * Gently pulls its child toward the cursor on fine-pointer devices and
 * snaps back with an elastic press settle when the pointer leaves.
 */
export default function Magnetic({ children, strength = 0.28, className = '' }) {
  const ref = useRef(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const finePointer = window.matchMedia?.('(pointer: fine)').matches
    if (reduced || !finePointer) return undefined

    const xTo = gsap.quickTo(el, 'x', { duration: 0.45, ease: 'power3.out' })
    const yTo = gsap.quickTo(el, 'y', { duration: 0.45, ease: 'power3.out' })

    const onMove = (event) => {
      const rect = el.getBoundingClientRect()
      const dx = event.clientX - (rect.left + rect.width / 2)
      const dy = event.clientY - (rect.top + rect.height / 2)
      xTo(dx * strength)
      yTo(dy * strength)
    }

    const onLeave = () => {
      xTo(0)
      yTo(0)
    }

    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    return () => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
    }
  }, [strength])

  return (
    <span className={`magnetic ${className}`.trim()} ref={ref}>
      {children}
    </span>
  )
}
