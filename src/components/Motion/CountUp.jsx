import { useEffect, useRef } from 'react'
import gsap from 'gsap'

const defaultFormat = new Intl.NumberFormat('en-US')

/**
 * GSAP-powered smooth numeric counter for live totals and heatmap readouts.
 */
export default function CountUp({ value = 0, duration = 0.7, format = defaultFormat }) {
  const ref = useRef(null)
  const prevRef = useRef(value)

  useEffect(() => {
    const el = ref.current
    if (!el) return undefined

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const target = Number.isFinite(value) ? value : 0
    if (reduced) {
      el.textContent = format.format(Math.round(target))
      prevRef.current = target
      return undefined
    }

    const obj = { n: prevRef.current }
    const tween = gsap.to(obj, {
      n: target,
      duration,
      ease: 'power3.out',
      onUpdate: () => {
        el.textContent = format.format(Math.round(obj.n))
      },
      onComplete: () => {
        prevRef.current = target
      },
    })

    return () => tween.kill()
  }, [value, duration, format])

  return <span ref={ref}>{defaultFormat.format(Math.round(Number.isFinite(value) ? value : 0))}</span>
}
