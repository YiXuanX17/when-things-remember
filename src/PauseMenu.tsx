{\rtf1\ansi\ansicpg936\cocoartf2907
\cocoatextscaling0\cocoaplatform0{\fonttbl\f0\fswiss\fcharset0 Helvetica;}
{\colortbl;\red255\green255\blue255;}
{\*\expandedcolortbl;;}
\paperw11900\paperh16840\margl1440\margr1440\vieww11520\viewh8400\viewkind0
\pard\tx720\tx1440\tx2160\tx2880\tx3600\tx4320\tx5040\tx5760\tx6480\tx7200\tx7920\tx8640\pardirnatural\partightenfactor0

\f0\fs24 \cf0 \
import \{ useCallback, useEffect, useRef, useState \} from "react";\
\
type PauseMenuProps = \{\
  isPaused: boolean;\
  onPauseChange: (paused: boolean) => void;\
\};\
\
type PauseItem = \{\
  label: string;\
  x: number;\
  y: number;\
  width: number;\
  height: number;\
\};\
\
type Particle = \{\
  tx: number;\
  ty: number;\
  itemIndex: number;\
  r: number;\
  delay: number;\
  x: number;\
  y: number;\
  vx: number;\
  vy: number;\
  alpha: number;\
  phase: number;\
\};\
\
const MENU_LABELS = ["RETURN", "ABOUT"];\
\
export default function PauseMenu(\{\
  isPaused,\
  onPauseChange,\
\}: PauseMenuProps) \{\
  const canvasRef = useRef<HTMLCanvasElement>(null);\
  const itemsRef = useRef<PauseItem[]>([]);\
  const particlesRef = useRef<Particle[]>([]);\
  const pointerRef = useRef(\{\
    x: 0,\
    y: 0,\
    active: false,\
  \});\
\
  const [showAbout, setShowAbout] = useState(false);\
\
  const closeMenu = useCallback(() => \{\
    setShowAbout(false);\
    onPauseChange(false);\
  \}, [onPauseChange]);\
\
  const openMenu = useCallback(() => \{\
    setShowAbout(false);\
    onPauseChange(true);\
  \}, [onPauseChange]);\
\
  // ESC\uc0\u65306 \u25171 \u24320 \u26242 \u20572 \u33756 \u21333  / \u36820 \u22238 \u33756 \u21333  / \u20851 \u38381 \u33756 \u21333 \
  useEffect(() => \{\
    function handleKeyDown(event: KeyboardEvent) \{\
      if (event.key !== "Escape" || event.repeat) return;\
\
      event.preventDefault();\
\
      if (!isPaused) \{\
        openMenu();\
      \} else if (showAbout) \{\
        setShowAbout(false);\
      \} else \{\
        closeMenu();\
      \}\
    \}\
\
    window.addEventListener("keydown", handleKeyDown);\
\
    return () => \{\
      window.removeEventListener("keydown", handleKeyDown);\
    \};\
  \}, [isPaused, showAbout, openMenu, closeMenu]);\
\
  // \uc0\u26500 \u24314 \u31890 \u23376 \
  useEffect(() => \{\
    if (!isPaused || showAbout) return;\
\
    const canvas = canvasRef.current;\
    if (!canvas) return;\
\
    const ctx = canvas.getContext("2d", \{\
      willReadFrequently: true,\
    \});\
\
    if (!ctx) return;\
\
    let animationFrame = 0;\
    let startedAt = performance.now();\
    let lastTime = startedAt;\
    let width = 0;\
    let height = 0;\
\
    function buildParticles() \{\
      const canvas = canvasRef.current;\
      if (!canvas || !ctx) return;\
\
      const dpr = Math.min(window.devicePixelRatio || 1, 2);\
\
      width = window.innerWidth;\
      height = window.innerHeight;\
\
      canvas.width = width * dpr;\
      canvas.height = height * dpr;\
      canvas.style.width = `$\{width\}px`;\
      canvas.style.height = `$\{height\}px`;\
\
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);\
\
      const offscreen = document.createElement("canvas");\
      offscreen.width = width;\
      offscreen.height = height;\
\
      const textCtx = offscreen.getContext("2d", \{\
        willReadFrequently: true,\
      \});\
\
      if (!textCtx) return;\
\
      const fontSize = Math.max(\
        27,\
        Math.min(56, width * 0.052)\
      );\
\
      const gap = Math.min(92, height * 0.13);\
      const left = Math.max(40, width * 0.14);\
      const firstY = height / 2 - gap * 0.5;\
\
      const textParticles: \{\
        x: number;\
        y: number;\
        itemIndex: number;\
      \}[] = [];\
\
      const items: PauseItem[] = [];\
\
      MENU_LABELS.forEach((label, itemIndex) => \{\
        textCtx.clearRect(0, 0, width, height);\
\
        textCtx.font = `600 $\{fontSize\}px "DM Mono", monospace`;\
        textCtx.textBaseline = "middle";\
        textCtx.fillStyle = "#fff";\
\
        const y = firstY + itemIndex * gap;\
\
        textCtx.fillText(label, left, y);\
\
        const metrics = textCtx.measureText(label);\
\
        const bounds = \{\
          x: left - 18,\
          y: y - fontSize * 0.9,\
          width: metrics.width + 36,\
          height: fontSize * 1.8,\
        \};\
\
        items.push(\{\
          label,\
          ...bounds,\
        \});\
\
        const image = textCtx.getImageData(\
          Math.max(0, bounds.x),\
          Math.max(0, bounds.y),\
          Math.min(width, Math.ceil(bounds.width)),\
          Math.min(height, Math.ceil(bounds.height))\
        );\
\
        for (let py = 0; py < image.height; py += 4) \{\
          for (let px = 0; px < image.width; px += 4) \{\
            const alpha =\
              image.data[(py * image.width + px) * 4 + 3];\
\
            if (alpha > 100) \{\
              textParticles.push(\{\
                x: Math.max(0, bounds.x) + px,\
                y: Math.max(0, bounds.y) + py,\
                itemIndex,\
              \});\
            \}\
          \}\
        \}\
      \});\
\
      itemsRef.current = items;\
\
      const particles: Particle[] = [];\
\
      const backgroundCount = Math.max(\
        2500,\
        Math.min(4200, Math.floor((width * height) / 330))\
      );\
\
      // \uc0\u32972 \u26223 \u31890 \u23376 \
      for (let i = 0; i < backgroundCount; i++) \{\
        const x = Math.random() * width;\
        const band = i % 5;\
\
        const y =\
          height * (0.12 + band * 0.18) +\
          Math.sin(x * 0.006 + band * 1.7) *\
            (22 + band * 5) +\
          (Math.random() - 0.5) * 50;\
\
        particles.push(\{\
          tx: x,\
          ty: y,\
          itemIndex: -1,\
          r: 0.7 + Math.random() * 1.8,\
          delay: Math.random() * 1.1,\
          x: Math.random() * width,\
          y: -Math.random() * height * 1.5,\
          vx: (Math.random() - 0.5) * 18,\
          vy: Math.random() * 35,\
          alpha: 0.45 + Math.random() * 0.55,\
          phase: Math.random() * Math.PI * 2,\
        \});\
      \}\
\
      // \uc0\u25991 \u23383 \u31890 \u23376 \
      textParticles.forEach((point) => \{\
        particles.push(\{\
          tx: point.x,\
          ty: point.y,\
          itemIndex: point.itemIndex,\
          r: 0.75 + Math.random() * 1.5,\
          delay: Math.random() * 0.75,\
          x: Math.random() * width,\
          y: -Math.random() * height * 1.5,\
          vx: (Math.random() - 0.5) * 18,\
          vy: Math.random() * 35,\
          alpha: 0.45 + Math.random() * 0.55,\
          phase: Math.random() * Math.PI * 2,\
        \});\
      \});\
\
      particlesRef.current = particles;\
      startedAt = performance.now();\
      lastTime = startedAt;\
    \}\
\
    function animate(now: number) \{\
      if (!ctx) return;\
\
      const dt = Math.min(\
        0.033,\
        Math.max(0.001, (now - lastTime) / 1000)\
      );\
\
      lastTime = now;\
\
      const elapsed = (now - startedAt) / 1000;\
\
      const pointer = pointerRef.current;\
\
      const hoverIndex = itemsRef.current.findIndex((item) => \{\
        return (\
          pointer.active &&\
          pointer.x >= item.x &&\
          pointer.x <= item.x + item.width &&\
          pointer.y >= item.y &&\
          pointer.y <= item.y + item.height\
        );\
      \});\
\
      ctx.clearRect(0, 0, width, height);\
\
      ctx.fillStyle = "#09090B";\
      ctx.fillRect(0, 0, width, height);\
\
      for (const p of particlesRef.current) \{\
        const age = elapsed - p.delay;\
\
        const turbulence =\
          Math.sin(\
            elapsed * 2.2 + p.phase + p.tx * 0.008\
          ) *\
          Math.max(0, 1.5 - age) *\
          80;\
\
        const tx = p.tx + (p.itemIndex < 0 ? turbulence : 0);\
\
        const ty =\
          p.ty +\
          (p.itemIndex < 0\
            ? Math.sin(elapsed * 1.6 + p.phase) * 8\
            : 0);\
\
        let ax = (tx - p.x) * 15 - p.vx * 5.2;\
        let ay = (ty - p.y) * 15 - p.vy * 5.2;\
\
        // \uc0\u21021 \u22987 \u19979 \u22368 \u25928 \u26524 \
        if (age < 1.25) \{\
          ay += 560 * (1 - Math.max(0, age) / 1.25);\
        \}\
\
        // \uc0\u40736 \u26631 \u38468 \u36817 \u30340 \u31890 \u23376 \u25200 \u21160 \
        if (pointer.active) \{\
          const dx = p.x - pointer.x;\
          const dy = p.y - pointer.y;\
          const dist2 = dx * dx + dy * dy;\
\
          if (dist2 < 185 * 185 && dist2 > 1) \{\
            const dist = Math.sqrt(dist2);\
\
            const force =\
              (1 - dist / 185) *\
              (p.itemIndex === hoverIndex ? 1050 : 720);\
\
            ax +=\
              (dx / dist) * force -\
              (dy / dist) * force * 0.22;\
\
            ay +=\
              (dy / dist) * force +\
              (dx / dist) * force * 0.22;\
          \}\
        \}\
\
        // \uc0\u40736 \u26631 \u24748 \u20572 \u25991 \u23383 \u30340 \u36731 \u24494 \u25200 \u21160 \
        if (p.itemIndex === hoverIndex) \{\
          ax += Math.sin(now * 0.008 + p.phase) * 45;\
          ay += Math.cos(now * 0.008 + p.phase) * 45;\
        \}\
\
        p.vx += ax * dt;\
        p.vy += ay * dt;\
\
        p.x += p.vx * dt;\
        p.y += p.vy * dt;\
\
        const speed = Math.hypot(p.vx, p.vy);\
\
        ctx.globalAlpha = Math.min(\
          1,\
          p.alpha * (0.62 + speed / 800)\
        );\
\
        ctx.fillStyle =\
          p.itemIndex === hoverIndex || speed > 170\
            ? "#DFFE78"\
            : "#EAEAEA";\
\
        const size = p.r * (speed > 190 ? 1.18 : 1);\
\
        ctx.fillRect(p.x, p.y, size, size);\
      \}\
\
      ctx.globalAlpha = 1;\
\
      animationFrame = requestAnimationFrame(animate);\
    \}\
\
    function handlePointerMove(event: PointerEvent) \{\
      pointerRef.current = \{\
        x: event.clientX,\
        y: event.clientY,\
        active: true,\
      \};\
\
      const hovering = itemsRef.current.some((item) => \{\
        return (\
          event.clientX >= item.x &&\
          event.clientX <= item.x + item.width &&\
          event.clientY >= item.y &&\
          event.clientY <= item.y + item.height\
        );\
      \});\
\
      canvas.style.cursor = hovering ? "pointer" : "default";\
    \}\
\
    function handlePointerLeave() \{\
      pointerRef.current.active = false;\
    \}\
\
    function handleClick(event: MouseEvent) \{\
      const itemIndex = itemsRef.current.findIndex((item) => \{\
        return (\
          event.clientX >= item.x &&\
          event.clientX <= item.x + item.width &&\
          event.clientY >= item.y &&\
          event.clientY <= item.y + item.height\
        );\
      \});\
\
      if (itemIndex === 0) \{\
        closeMenu();\
      \} else if (itemIndex === 1) \{\
        setShowAbout(true);\
      \}\
    \}\
\
    buildParticles();\
\
    canvas.addEventListener("pointermove", handlePointerMove);\
    canvas.addEventListener("pointerleave", handlePointerLeave);\
    canvas.addEventListener("click", handleClick);\
\
    window.addEventListener("resize", buildParticles);\
\
    animationFrame = requestAnimationFrame(animate);\
\
    return () => \{\
      cancelAnimationFrame(animationFrame);\
\
      canvas.removeEventListener("pointermove", handlePointerMove);\
      canvas.removeEventListener("pointerleave", handlePointerLeave);\
      canvas.removeEventListener("click", handleClick);\
\
      window.removeEventListener("resize", buildParticles);\
    \};\
  \}, [isPaused, showAbout, closeMenu]);\
\
  return (\
    <>\
      <style>\{`\
        .pause-menu-toggle \{\
          position: fixed;\
          top: 25px;\
          right: 30px;\
          z-index: 10002;\
          width: 42px;\
          height: 42px;\
          padding: 8px;\
          display: flex;\
          flex-direction: column;\
          justify-content: center;\
          gap: 6px;\
          border: none;\
          background: transparent;\
          cursor: pointer;\
        \}\
\
        .pause-menu-toggle span \{\
          display: block;\
          width: 25px;\
          height: 2px;\
          background: white;\
          box-shadow: 1px 1px 3px rgba(0,0,0,.9);\
          transition: transform .25s, opacity .25s;\
        \}\
\
        .pause-menu-toggle:hover span \{\
          transform: translateX(-3px);\
        \}\
\
        .pause-menu-overlay \{\
          position: fixed;\
          inset: 0;\
          z-index: 10000;\
          overflow: hidden;\
          background: #09090B;\
        \}\
\
        .pause-menu-canvas \{\
          position: absolute;\
          inset: 0;\
          width: 100%;\
          height: 100%;\
        \}\
\
        .pause-instructions \{\
          position: absolute;\
          left: max(40px, 14vw);\
          bottom: 12%;\
          z-index: 2;\
          color: rgba(255,255,255,.65);\
          font-family: "DM Mono", monospace;\
          font-size: 12px;\
          line-height: 2;\
          letter-spacing: .04em;\
          pointer-events: none;\
        \}\
\
        .pause-instructions p \{\
          margin: 0;\
        \}\
\
        .pause-about \{\
          position: absolute;\
          inset: 0;\
          z-index: 3;\
          display: flex;\
          flex-direction: column;\
          justify-content: center;\
          padding: 10vw 14vw;\
          color: #EAEAEA;\
          background: rgba(9,9,11,.96);\
          font-family: "DM Mono", monospace;\
        \}\
\
        .pause-about h2 \{\
          margin: 0 0 28px;\
          color: #DFFE78;\
          font-size: clamp(24px, 4vw, 42px);\
          font-weight: 500;\
        \}\
\
        .pause-about p \{\
          max-width: 600px;\
          font-size: 13px;\
          line-height: 2;\
          color: rgba(255,255,255,.7);\
        \}\
\
        .pause-about button \{\
          align-self: flex-start;\
          margin-top: 30px;\
          padding: 8px 0;\
          border: none;\
          background: transparent;\
          color: white;\
          font: inherit;\
          font-size: 13px;\
          cursor: pointer;\
        \}\
\
        .pause-about button:hover \{\
          color: #DFFE78;\
        \}\
\
        @media (max-width: 600px) \{\
          .pause-menu-toggle \{\
            top: 16px;\
            right: 16px;\
          \}\
\
          .pause-instructions \{\
            bottom: 8%;\
            font-size: 10px;\
          \}\
        \}\
      `\}</style>\
\
      <button\
        className="pause-menu-toggle"\
        aria-label=\{isPaused ? "Resume" : "Open pause menu"\}\
        onClick=\{() => (isPaused ? closeMenu() : openMenu())\}\
      >\
        <span />\
        <span />\
        <span />\
      </button>\
\
      \{isPaused && (\
        <div\
          className="pause-menu-overlay"\
          onWheel=\{(event) => \{\
            event.preventDefault();\
            event.stopPropagation();\
          \}\}\
        >\
          \{!showAbout && (\
            <>\
              <canvas\
                ref=\{canvasRef\}\
                className="pause-menu-canvas"\
              />\
\
              <div className="pause-instructions">\
                <p>[ MOUSE WHEEL ] \'97 ZOOM IN / OUT</p>\
                <p>[ HOLD LEFT CLICK ] \'97 OPEN MEMORY WHEEL</p>\
                <p>[ ESC ] \'97 RESUME / BACK</p>\
              </div>\
            </>\
          )\}\
\
          \{showAbout && (\
            <div className="pause-about">\
              <h2>ABOUT</h2>\
              <p>\
                WHEN THINGS REMEMBER\
              </p>\
              <p>\
                An interactive memory space exploring the\
                relationship between objects, memories and\
                fragmented recollections.\
              </p>\
              <button onClick=\{() => setShowAbout(false)\}>\
                \uc0\u8592  BACK\
              </button>\
            </div>\
          )\}\
        </div>\
      )\}\
    </>\
  );\
\}\
}