import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AdditiveBlending,
  AmbientLight,
  BackSide,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Raycaster,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  WebGLRenderer,
} from 'three'
import { Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react'
import { countryFeatures } from '../../data/worldMap.js'
import {
  createBaseMapCanvas,
  createCountryLocator,
  createHighlightLayer,
} from './globeTexture.js'
import './Globe.css'

/* Globe framing: fraction of the limiting viewport dimension the sphere fills. */
const GLOBE_FILL = 0.78
const ZOOM_MIN = 0.72
const ZOOM_MAX = 1.65
const TILT_RADIANS = (-23.4 * Math.PI) / 180
const PITCH_LIMIT = 1.0
/* Where the globe faces on load: ~16°E, putting Europe and Africa in view. */
const INITIAL_YAW = -Math.PI / 2 - 0.28
const INITIAL_PITCH = 0.14
const AUTO_ROTATE_SPEED = 0.075
const DRAG_SENSITIVITY = 0.0052
const CLICK_SLOP_PX = 6
const CLICK_MAX_MS = 700
const TOOLTIP_EDGE_PADDING = 104
const TOOLTIP_TOP_PADDING = 56

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)

/**
 * Star field: two layers of soft points on a large shell around the scene.
 * Purely decorative.
 */
function createStars() {
  const layers = [
    { count: 650, radiusMin: 18, radiusMax: 52, size: 0.055, opacity: 0.55 },
    { count: 110, radiusMin: 16, radiusMax: 44, size: 0.11, opacity: 0.9 },
  ]

  return layers.map((layer) => {
    const positions = new Float32Array(layer.count * 3)
    for (let i = 0; i < layer.count; i += 1) {
      /* Uniform distribution on a sphere. */
      const u = Math.random() * 2 - 1
      const theta = Math.random() * Math.PI * 2
      const ring = Math.sqrt(1 - u * u)
      const radius = layer.radiusMin + Math.random() * (layer.radiusMax - layer.radiusMin)
      positions[i * 3] = Math.cos(theta) * ring * radius
      positions[i * 3 + 1] = u * radius
      positions[i * 3 + 2] = Math.sin(theta) * ring * radius
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    const material = new PointsMaterial({
      color: 0xfaf4e6,
      size: layer.size,
      sizeAttenuation: true,
      transparent: true,
      opacity: layer.opacity,
      depthWrite: false,
    })
    return new Points(geometry, material)
  })
}

/**
 * Interactive WebGL globe.
 *
 * Props:
 *   selectedCountry  — `{ id, name } | null`
 *   onSelectCountry  — called with `{ id, name }`, or `null` when the ocean or
 *                      the already-selected country is clicked
 *   onUnavailable    — called when a WebGL context cannot be created so the
 *                      parent can fall back to the flat SVG map
 *
 * TODO: Customize the globe's look in Globe.css and the viewer / ink tokens
 *       in src/styles/theme.css. Texture paint colors live in the PAINT table
 *       of globeTexture.js; the WebGL lights, stars and glow below are the
 *       deliberate literal exceptions kept in sync with the paper palette.
 */
const countFormat = new Intl.NumberFormat('en-US')

export default function Globe({ selectedCountry, onSelectCountry, onUnavailable, heatmap }) {
  const containerRef = useRef(null)
  const apiRef = useRef(null)
  const onSelectRef = useRef(onSelectCountry)
  const onUnavailableRef = useRef(onUnavailable)
  const selectedIdRef = useRef(selectedCountry?.id ?? null)
  const hoveredIdRef = useRef(null)
  const heatmapRef = useRef(heatmap)
  const spinningRef = useRef(true)
  const heatmapEnabled = Boolean(heatmap?.enabled)

  /* Tooltip state: { id, name, x, y } (container-relative pixels) or null. */
  const [hover, setHover] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [spinning, setSpinning] = useState(true)

  useEffect(() => {
    onSelectRef.current = onSelectCountry
  }, [onSelectCountry])

  useEffect(() => {
    onUnavailableRef.current = onUnavailable
  }, [onUnavailable])

  /* Keep the highlight texture in sync with the selected country and heatmap. */
  useEffect(() => {
    selectedIdRef.current = selectedCountry?.id ?? null
    apiRef.current?.redrawHighlight()
  }, [selectedCountry])

  useEffect(() => {
    heatmapRef.current = heatmap
    apiRef.current?.redrawHighlight()
  }, [heatmap])

  /* Spin toggle from the controls. */
  useEffect(() => {
    spinningRef.current = spinning
  }, [spinning])

  /* ---------------------------------------------------------------------
     Mount: build the scene, textures, interaction and the render loop.
     --------------------------------------------------------------------- */
  useEffect(() => {
    const container = containerRef.current
    if (!container) return undefined

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    spinningRef.current = !reduceMotion
    setSpinning(!reduceMotion)

    /* Fresh canvas per mount keeps the WebGL context lifecycle simple. */
    const canvas = document.createElement('canvas')
    canvas.className = 'globe__canvas'
    canvas.setAttribute('role', 'img')
    canvas.setAttribute(
      'aria-label',
      'Interactive 3D globe. Drag to spin it, click a country to select it. Use the Map view for keyboard navigation.',
    )
    container.prepend(canvas)

    let renderer
    try {
      renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    } catch {
      canvas.remove()
      onUnavailableRef.current?.()
      return undefined
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setClearColor(0x000000, 0)

    const scene = new Scene()
    const camera = new PerspectiveCamera(36, 1, 0.1, 140)

    /* Lighting: warm paper ambient + cream key light + sunflower rim light,
       so the printed continents read as daylight stock on the blue plate. */
    const ambient = new AmbientLight(0xfff1dc, 1.25)
    const keyLight = new DirectionalLight(0xfff3e0, 2.3)
    keyLight.position.set(-2.4, 2.2, 3.2)
    const rimLight = new DirectionalLight(0xffc933, 0.85)
    rimLight.position.set(3, -1.5, -2.5)
    scene.add(ambient, keyLight, rimLight)

    /* Hierarchy: pitch (drag up/down) → axial tilt → spin (yaw) → globe meshes. */
    const pitchGroup = new Group()
    const tiltGroup = new Group()
    const spinGroup = new Group()
    pitchGroup.add(tiltGroup)
    tiltGroup.add(spinGroup)
    scene.add(pitchGroup)
    tiltGroup.rotation.z = TILT_RADIANS

    /* --- Textures & globe meshes ------------------------------------- */
    const baseTexture = new CanvasTexture(createBaseMapCanvas(countryFeatures))
    baseTexture.colorSpace = SRGBColorSpace
    baseTexture.anisotropy = renderer.capabilities.getMaxAnisotropy()

    const highlight = createHighlightLayer(countryFeatures)
    const highlightTexture = new CanvasTexture(highlight.canvas)
    highlightTexture.colorSpace = SRGBColorSpace
    highlightTexture.anisotropy = baseTexture.anisotropy

    const baseGeometry = new SphereGeometry(1, 96, 64)
    const baseMaterial = new MeshStandardMaterial({
      map: baseTexture,
      emissive: new Color(0xffffff),
      emissiveMap: baseTexture,
      emissiveIntensity: 0.22,
      roughness: 0.88,
      metalness: 0,
    })
    const baseMesh = new Mesh(baseGeometry, baseMaterial)

    const highlightGeometry = new SphereGeometry(1.0025, 96, 64)
    const highlightMaterial = new MeshBasicMaterial({
      map: highlightTexture,
      transparent: true,
      depthWrite: false,
    })
    const highlightMesh = new Mesh(highlightGeometry, highlightMaterial)
    spinGroup.add(baseMesh, highlightMesh)

    /* Atmosphere: fresnel glow rendered on the inside of a slightly larger sphere. */
    const glowGeometry = new SphereGeometry(1.17, 64, 48)
    const glowMaterial = new ShaderMaterial({
      uniforms: { glowColor: { value: new Color('#ffd45c') } },
      vertexShader: `
        varying vec3 vNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 glowColor;
        varying vec3 vNormal;
        void main() {
          float intensity = pow(0.62 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 3.0);
          gl_FragColor = vec4(glowColor, 1.0) * clamp(intensity, 0.0, 1.0);
        }
      `,
      side: BackSide,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
    const glowMesh = new Mesh(glowGeometry, glowMaterial)
    scene.add(glowMesh)

    const stars = createStars()
    for (const starLayer of stars) scene.add(starLayer)

    /* --- Interaction state -------------------------------------------- */
    let yaw = INITIAL_YAW
    let pitch = INITIAL_PITCH
    let yawVelocity = 0
    let pitchVelocity = 0
    let zoom = 1
    let dragging = false
    let draggingPointerId = null
    let lastX = 0
    let lastY = 0
    let movedPx = 0
    let downTime = 0
    let rafId = 0

    const raycaster = new Raycaster()
    const pointerNdc = new Vector2()
    const locateCountry = createCountryLocator(countryFeatures)

    function redrawHighlight() {
      highlight.draw({
        selectedId: selectedIdRef.current,
        hoveredId: hoveredIdRef.current,
        heatmap: heatmapRef.current,
      })
      highlightTexture.needsUpdate = true
    }

    /* ------------------------------------------------------------------
       Camera
       ------------------------------------------------------------------ */
    function fitCamera() {
      const width = container.clientWidth
      const height = container.clientHeight
      if (!width || !height) return
      const tanHalfFov = Math.tan((camera.fov * Math.PI) / 360)
      /* Distance at which the unit sphere fills GLOBE_FILL of the smaller dimension. */
      const distance = Math.max(
        1 / (GLOBE_FILL * tanHalfFov),
        1 / (GLOBE_FILL * tanHalfFov * (width / height)),
      )
      camera.position.z = distance / zoom
      camera.lookAt(0, 0, 0)
    }

    function resize() {
      const width = container.clientWidth
      const height = container.clientHeight
      if (!width || !height) return
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      fitCamera()
    }

    /* ------------------------------------------------------------------
       Picking & hover
       ------------------------------------------------------------------ */
    function getTooltipPosition(clientX, clientY) {
      const rect = container.getBoundingClientRect()
      const minX = Math.min(TOOLTIP_EDGE_PADDING, rect.width / 2)
      const maxX = Math.max(rect.width - TOOLTIP_EDGE_PADDING, rect.width / 2)
      return {
        x: clamp(clientX - rect.left, minX, maxX),
        y: Math.max(clientY - rect.top, TOOLTIP_TOP_PADDING),
      }
    }

    function countryAtClientPoint(clientX, clientY) {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return null
      pointerNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      )
      raycaster.setFromCamera(pointerNdc, camera)
      const hits = raycaster.intersectObject(baseMesh, false)
      if (hits.length === 0) return null
      /* Convert the world-space hit into the spinning globe's local frame,
         then read latitude / longitude off the unit sphere. */
      const local = baseMesh.worldToLocal(hits[0].point.clone())
      const radius = local.length()
      if (radius === 0) return null
      const lat = (Math.asin(clamp(local.y / radius, -1, 1)) * 180) / Math.PI
      const lon = (Math.atan2(-local.z, local.x) * 180) / Math.PI
      return locateCountry(lon, lat)
    }

    function updateHover(country, clientX, clientY) {
      if (!country) {
        if (hoveredIdRef.current !== null) {
          hoveredIdRef.current = null
          redrawHighlight()
        }
        setHover((prev) => (prev ? null : prev))
        return
      }
      const position = getTooltipPosition(clientX, clientY)
      if (hoveredIdRef.current !== country.id) {
        hoveredIdRef.current = country.id
        redrawHighlight()
      }
      setHover({ id: country.id, name: country.name, ...position })
    }

    /* ------------------------------------------------------------------
       Pointer & wheel handlers
       ------------------------------------------------------------------ */
    function handlePointerDown(event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      draggingPointerId = event.pointerId
      lastX = event.clientX
      lastY = event.clientY
      movedPx = 0
      downTime = performance.now()
      yawVelocity = 0
      pitchVelocity = 0
      try {
        canvas.setPointerCapture(event.pointerId)
      } catch {
        /* pointer capture is best-effort */
      }
    }

    function handlePointerMove(event) {
      if (draggingPointerId === event.pointerId) {
        const dx = event.clientX - lastX
        const dy = event.clientY - lastY
        lastX = event.clientX
        lastY = event.clientY
        movedPx += Math.abs(dx) + Math.abs(dy)
        if (!dragging && movedPx > CLICK_SLOP_PX) {
          dragging = true
          setDragging(true)
          updateHover(null)
        }
        if (dragging) {
          yaw += dx * DRAG_SENSITIVITY
          pitch = clamp(pitch + dy * DRAG_SENSITIVITY, -PITCH_LIMIT, PITCH_LIMIT)
          yawVelocity = dx * DRAG_SENSITIVITY * 0.72
          pitchVelocity = dy * DRAG_SENSITIVITY * 0.72
        }
        return
      }
      if (event.pointerType === 'touch') return
      updateHover(countryAtClientPoint(event.clientX, event.clientY), event.clientX, event.clientY)
    }

    function handlePointerUp(event) {
      if (draggingPointerId !== event.pointerId) return
      draggingPointerId = null
      try {
        canvas.releasePointerCapture(event.pointerId)
      } catch {
        /* ignore */
      }
      const wasDragging = dragging
      dragging = false
      setDragging(false)

      if (wasDragging || performance.now() - downTime > CLICK_MAX_MS) return

      /* A click (not a drag): pick the country under the release point. */
      const country = countryAtClientPoint(event.clientX, event.clientY)
      if (country) {
        if (selectedIdRef.current === country.id) onSelectRef.current?.(null)
        else onSelectRef.current?.({ id: country.id, name: country.name })
      } else if (selectedIdRef.current !== null) {
        /* Clicking the ocean clears the selection. */
        onSelectRef.current?.(null)
      }
      if (event.pointerType !== 'touch') {
        updateHover(country, event.clientX, event.clientY)
      }
    }

    function handlePointerCancel(event) {
      if (draggingPointerId !== event.pointerId) return
      draggingPointerId = null
      dragging = false
      setDragging(false)
      yawVelocity = 0
      pitchVelocity = 0
    }

    function handlePointerLeave(event) {
      if (event.pointerType === 'touch' || draggingPointerId !== null) return
      updateHover(null)
    }

    function handleWheel(event) {
      event.preventDefault()
      zoom = clamp(zoom * Math.exp(-event.deltaY * 0.0012), ZOOM_MIN, ZOOM_MAX)
      fitCamera()
    }

    /* ------------------------------------------------------------------
       Imperative API used by the React controls
       ------------------------------------------------------------------ */
    function zoomBy(factor) {
      zoom = clamp(zoom * factor, ZOOM_MIN, ZOOM_MAX)
      fitCamera()
    }

    function resetView() {
      zoom = 1
      yaw = INITIAL_YAW
      pitch = INITIAL_PITCH
      yawVelocity = 0
      pitchVelocity = 0
      fitCamera()
    }

    apiRef.current = { redrawHighlight, zoomBy, resetView }

    canvas.addEventListener('pointerdown', handlePointerDown)
    canvas.addEventListener('pointermove', handlePointerMove)
    canvas.addEventListener('pointerup', handlePointerUp)
    canvas.addEventListener('pointercancel', handlePointerCancel)
    canvas.addEventListener('pointerleave', handlePointerLeave)
    canvas.addEventListener('wheel', handleWheel, { passive: false })

    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(container)

    redrawHighlight()
    resize()

    /* ------------------------------------------------------------------
       Render loop
       ------------------------------------------------------------------ */
    let lastTime = performance.now()
    function frame(now) {
      const delta = Math.min((now - lastTime) / 1000, 0.05)
      lastTime = now

      const idle = !dragging && draggingPointerId === null && hoveredIdRef.current === null
      if (spinningRef.current && idle) yaw += delta * AUTO_ROTATE_SPEED

      if (!dragging) {
        yaw += yawVelocity
        pitch = clamp(pitch + pitchVelocity, -PITCH_LIMIT, PITCH_LIMIT)
        yawVelocity *= 0.92
        pitchVelocity *= 0.92
        if (Math.abs(yawVelocity) < 1e-5) yawVelocity = 0
        if (Math.abs(pitchVelocity) < 1e-5) pitchVelocity = 0
      }

      spinGroup.rotation.y = yaw
      pitchGroup.rotation.x = pitch

      if (!reduceMotion) {
        for (const starLayer of stars) starLayer.rotation.y += delta * 0.004
      }

      renderer.render(scene, camera)
      rafId = requestAnimationFrame(frame)
    }
    rafId = requestAnimationFrame(frame)

    /* ------------------------------------------------------------------
       Cleanup
       ------------------------------------------------------------------ */
    return () => {
      cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      canvas.removeEventListener('pointerdown', handlePointerDown)
      canvas.removeEventListener('pointermove', handlePointerMove)
      canvas.removeEventListener('pointerup', handlePointerUp)
      canvas.removeEventListener('pointercancel', handlePointerCancel)
      canvas.removeEventListener('pointerleave', handlePointerLeave)
      canvas.removeEventListener('wheel', handleWheel)

      apiRef.current = null
      hoveredIdRef.current = null

      baseTexture.dispose()
      highlightTexture.dispose()
      baseGeometry.dispose()
      baseMaterial.dispose()
      highlightGeometry.dispose()
      highlightMaterial.dispose()
      glowGeometry.dispose()
      glowMaterial.dispose()
      for (const starLayer of stars) {
        starLayer.geometry.dispose()
        starLayer.material.dispose()
      }
      renderer.dispose()
      canvas.remove()
    }
  }, [])

  const handleZoomIn = useCallback(() => apiRef.current?.zoomBy(1.18), [])
  const handleZoomOut = useCallback(() => apiRef.current?.zoomBy(1 / 1.18), [])
  const handleReset = useCallback(() => apiRef.current?.resetView(), [])

  const rootClassName = ['globe', dragging ? 'globe--dragging' : '', hover ? 'globe--hovering' : '']
    .filter(Boolean)
    .join(' ')

  return (
    <div className={rootClassName} ref={containerRef}>
      {/* TODO: Customize globe tooltip (colors, radius, offset) */}
      {hover && (
        <div
          className="globe__tooltip"
          role="tooltip"
          style={{ left: `${hover.x}px`, top: `${hover.y}px` }}
        >
          <span className="globe__tooltip-name">{hover.name}</span>
          {heatmapEnabled && (
            <span className="map__tooltip-count">
              {(() => {
                const n = heatmap.counts?.get(hover.id) ?? 0
                return n > 0 ? `${countFormat.format(n)} works` : 'No indexed works'
              })()}
            </span>
          )}
          <span className="globe__tooltip-hint">
            {selectedCountry?.id === hover.id ? 'Click to deselect' : 'Click to select'}
          </span>
        </div>
      )}

      {/* TODO: Customize globe controls (button shape, glass fill, hover states) */}
      <div className="globe__controls" role="group" aria-label="Globe controls">
        <button type="button" className="globe__control" onClick={handleZoomIn} aria-label="Zoom in" title="Zoom in">
          <Plus size={17} strokeWidth={2.2} aria-hidden="true" />
        </button>
        <button type="button" className="globe__control" onClick={handleZoomOut} aria-label="Zoom out" title="Zoom out">
          <Minus size={17} strokeWidth={2.2} aria-hidden="true" />
        </button>
        <button type="button" className="globe__control" onClick={handleReset} aria-label="Reset globe view" title="Reset view">
          <RotateCcw size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="globe__control globe__control--toggle"
          onClick={() => setSpinning((value) => !value)}
          aria-label={spinning ? 'Pause rotation' : 'Spin the globe'}
          aria-pressed={spinning}
          title={spinning ? 'Pause rotation' : 'Spin the globe'}
        >
          {spinning ? (
            <Pause size={16} strokeWidth={2.2} aria-hidden="true" />
          ) : (
            <Play size={16} strokeWidth={2.2} aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  )
}
