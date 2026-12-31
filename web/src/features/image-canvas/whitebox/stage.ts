import { t } from 'i18next'
import {
  Box3,
  Color,
  DirectionalLight,
  Fog,
  GridHelper,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'

import { frameCamera, type Direction } from './framing'
import { applyItem, createModels } from './models'
import { outputSize, sampleScene, type Item, type WhiteScene } from './scene'

export type { Direction } from './framing'

function pixelFile(canvas: HTMLCanvasElement) {
  return new Promise<File>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob?.size) {
        return reject(new Error(t('Could not render the scene.')))
      }
      resolve(new File([blob], 'white-model.png', { type: 'image/png' }))
    }, 'image/png')
  })
}

// Both interactive and headless rendering acquire exactly one WebGL context.
// The workflow opens it before submitting any billable generation request.
export function createStage(host?: HTMLDivElement) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2', { antialias: true, alpha: false })
  if (!context || context.isContextLost()) {
    throw new Error(t('Enable WebGL 2 to use the 3D director.'))
  }
  const renderer = new WebGLRenderer({
    canvas,
    context,
    antialias: true,
    alpha: false,
  })
  canvas.className = 'block touch-none outline-none'
  host?.appendChild(canvas)
  const world = new Scene()
  world.background = new Color(0xc6cbd1)
  const mist = new Fog(world.background, 6, 24)
  world.fog = mist
  const camera = new PerspectiveCamera(36, 1, 0.025, 500)
  const subjects = new Group()
  const models = createModels()
  const rigs: ReturnType<typeof models.build>[] = []
  const floor = new Mesh(
    new PlaneGeometry(500, 500),
    new MeshStandardMaterial({ color: 0xcdd1d6, roughness: 1 })
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  const grid = new GridHelper(8, 16, 0x7188a0, 0x8a99aa)
  grid.position.y = 0.004
  grid.material.transparent = true
  grid.material.opacity = 0.32
  grid.material.depthWrite = false
  const key = new DirectionalLight(0xfff8ee, 2.05)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.normalBias = 0.009
  key.shadow.bias = -0.00025
  key.shadow.radius = 3
  const rim = new DirectionalLight(0xe0ebff, 0.8)
  rim.position.set(2, 3, -5)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  world.add(
    subjects,
    grid,
    floor,
    key,
    key.target,
    rim,
    new HemisphereLight(0xf0f5ff, 0xbdc3ce, 1.82)
  )
  let size: [number, number] = [1536, 1152]
  let frame: number | undefined
  function draw() {
    if (!host || frame !== undefined) return
    frame = requestAnimationFrame(() => {
      frame = undefined
      renderer.render(world, camera)
    })
  }
  function resize() {
    if (!host) return
    const scale = Math.min(
      host.clientWidth / size[0],
      host.clientHeight / size[1]
    )
    if (scale <= 0) return
    const width = Math.round(size[0] * scale)
    const height = Math.round(size[1] * scale)
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    renderer.setSize(Math.round(width * dpr), Math.round(height * dpr), false)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    host.style.setProperty('--shot-width', canvas.style.width)
    host.style.setProperty('--shot-height', canvas.style.height)
    draw()
  }
  const observer = host ? new ResizeObserver(resize) : undefined
  if (host) observer?.observe(host)
  function update(scene: WhiteScene) {
    const dims = outputSize(scene.ratio)
    if (size[0] !== dims[0] || size[1] !== dims[1]) {
      size = dims
      resize()
    }
    camera.aspect = size[0] / size[1]
    camera.fov = scene.camera.fov
    camera.updateProjectionMatrix()
    while (rigs.length > scene.objects.length) {
      const rig = rigs.pop()
      if (rig) subjects.remove(rig.root)
    }
    scene.objects.forEach((item, index) => {
      if (rigs[index]?.kind !== item.kind) {
        if (rigs[index]) subjects.remove(rigs[index].root)
        rigs[index] = models.build(item.kind)
        subjects.add(rigs[index].root)
      }
      applyItem(rigs[index], item)
    })
    const angle = MathUtils.degToRad(scene.light)
    const center = key.target.position.fromArray(scene.camera.target)
    grid.position.x = Math.round(center.x)
    grid.position.z = Math.round(center.z)
    const radius = Math.max(
      3,
      new Box3().setFromObject(subjects).getSize(new Vector3()).length()
    )
    mist.near = camera.position.distanceTo(center) + radius
    mist.far = mist.near + 16
    key.position
      .set(Math.sin(angle) * 7, 9, Math.cos(angle) * 7)
      .multiplyScalar(Math.max(1, radius / 7))
      .add(center)
    Object.assign(key.shadow.camera, {
      left: -radius,
      right: radius,
      bottom: -radius,
      top: radius,
      far: Math.max(50, radius * 3),
    })
    key.shadow.camera.updateProjectionMatrix()
    draw()
  }
  function fit(view: Direction, target: Vector3, index?: number) {
    const selected = index === undefined ? undefined : rigs[index]
    frameCamera(
      camera,
      target,
      new Box3().setFromObject(selected?.root ?? subjects, true),
      view
    )
  }
  function ground(index: number, item: Item, clearance = 0): Item {
    const rig = rigs[index]
    applyItem(rig, item)
    const min = new Box3().setFromObject(rig.root, true).min.y
    rig.root.position.y = MathUtils.clamp(
      item.position[1] - min + clearance,
      -25,
      25
    )
    return { ...item, position: rig.root.position.toArray() }
  }
  function render() {
    if (renderer.getContext().isContextLost()) {
      throw new Error(t('Enable WebGL 2 to use the 3D director.'))
    }
    const showGrid = grid.visible
    try {
      grid.visible = false
      renderer.setSize(size[0], size[1], false)
      renderer.render(world, camera)
      return pixelFile(canvas)
    } finally {
      grid.visible = showGrid
      resize()
    }
  }
  async function renderAnimation(
    scene: WhiteScene,
    fps = scene.animation?.fps ?? 24,
    duration = scene.animation?.duration ?? 5
  ) {
    if (!canvas.captureStream || typeof MediaRecorder === 'undefined') {
      throw new Error(t('This browser cannot export reference videos.'))
    }
    const stream = canvas.captureStream(fps)
    const mimeType = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ].find((value) => MediaRecorder.isTypeSupported(value))
    if (!mimeType) {
      stream.getTracks().forEach((track) => track.stop())
      throw new Error(t('This browser cannot export reference videos.'))
    }
    const recorder = new MediaRecorder(stream, { mimeType })
    const chunks: Blob[] = []
    const stopped = new Promise<Blob>((resolve, reject) => {
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size) chunks.push(event.data)
      })
      recorder.addEventListener('error', () =>
        reject(new Error(t('Could not render the reference video.')))
      )
      recorder.addEventListener('stop', () =>
        resolve(new Blob(chunks, { type: mimeType }))
      )
    })
    const total = Math.max(1, Math.ceil(duration * fps))
    try {
      renderer.setSize(size[0], size[1], false)
      recorder.start()
      for (let frame = 0; frame < total; frame += 1) {
        update(sampleScene(scene, (frame / Math.max(1, total - 1)) * duration))
        renderer.render(world, camera)
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve())
        )
      }
      recorder.stop()
      const blob = await stopped
      if (!blob.size) {
        throw new Error(t('Could not render the reference video.'))
      }
      return new File([blob], 'white-model-reference.webm', {
        type: mimeType,
      })
    } finally {
      if (recorder.state !== 'inactive') recorder.stop()
      stream.getTracks().forEach((track) => track.stop())
      update(scene)
      resize()
    }
  }
  return {
    canvas,
    world,
    rigs,
    subjects,
    camera,
    grid,
    draw,
    fit,
    update,
    render,
    renderAnimation,
    ground,
    dispose() {
      if (frame !== undefined) cancelAnimationFrame(frame)
      observer?.disconnect()
      grid.dispose()
      key.shadow.dispose()
      floor.geometry.dispose()
      floor.material.dispose()
      models.dispose()
      renderer.dispose()
      context?.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.remove()
    },
  }
}
