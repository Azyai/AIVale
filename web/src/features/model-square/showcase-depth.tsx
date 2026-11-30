import { useRef, useState } from 'react'

import './showcase-depth.css'

const spriteLayers = {
  instrument: ['base', 'circuit', 'lenses', 'glass'],
  documents: ['plinth', 'table', 'page', 'highlight'],
} as const

export function ShowcaseDepthArtwork(props: {
  scene: keyof typeof spriteLayers
  poster: string
  alt: string
  className?: string
}) {
  const [ready, setReady] = useState(false)
  const sprites = useRef<HTMLDivElement>(null)
  const isHero = props.scene === 'instrument'
  const atlas = `/visuals/model-library-${props.scene}-layers.webp`

  function prepareSprites() {
    const images = sprites.current?.querySelectorAll('img')
    if (!images) return
    void Promise.all([...images].map((image) => image.decode())).then(
      () => setReady(true),
      () => setReady(false)
    )
  }

  return (
    <figure
      className={
        props.className
          ? `model-showcase-depth ${props.className}`
          : 'model-showcase-depth'
      }
      data-depth={props.scene}
      data-depth-ready={ready}
    >
      <img
        className='model-showcase-depth-poster'
        src={props.poster}
        alt={props.alt}
        width={isHero ? 1536 : 1200}
        height={isHero ? 1024 : 800}
        loading={isHero ? 'eager' : 'lazy'}
        fetchPriority={isHero ? 'high' : undefined}
        decoding='async'
      />
      <div
        className='model-showcase-depth-sprites'
        aria-hidden='true'
        ref={sprites}
      >
        {spriteLayers[props.scene].map((layer, index) => (
          <span
            key={layer}
            className='model-showcase-depth-layer'
            data-layer={layer}
            data-cell={index}
          >
            <img
              src={atlas}
              alt=''
              width={1536}
              height={1024}
              loading={isHero ? 'eager' : 'lazy'}
              decoding='async'
              onLoad={index === 0 ? prepareSprites : undefined}
            />
          </span>
        ))}
      </div>
    </figure>
  )
}
