import { t } from 'i18next'
import { Vector3 } from 'three'

import { sceneSchema, type WhiteScene } from './scene'
import { createStage } from './stage'

// The generator supplies floor clearance in position.y. The returned scene
// stores each object's world-space pivot, exactly as the editor expects.
export function createWhiteRenderer() {
  let stage: ReturnType<typeof createStage>
  try {
    stage = createStage()
  } catch (cause) {
    throw new Error(t('Enable WebGL 2 to use the 3D director.'), { cause })
  }
  let disposed = false
  return {
    async render(
      input: WhiteScene,
      onPrepared?: (scene: WhiteScene) => void
    ): Promise<{ scene: WhiteScene; file: File }> {
      const result = sceneSchema.safeParse(input)
      if (disposed || !result.success || !result.data.objects.length) {
        throw new Error(t('Could not render the scene.'))
      }
      const scene = result.data
      stage.camera.position.fromArray(scene.camera.position)
      const target = new Vector3().fromArray(scene.camera.target)
      stage.update(scene)
      scene.objects = scene.objects.map((item, index) =>
        stage.ground(index, item, Math.max(0, item.position[1]))
      )
      stage.fit('fit', target)
      scene.camera = {
        target: target.toArray(),
        position: stage.camera.position.toArray(),
        fov: stage.camera.fov,
      }
      stage.update(scene)
      // Retain the editable, framed scene if PNG creation or storage fails.
      onPrepared?.(scene)
      const file = await stage.render()
      return { scene, file }
    },
    dispose() {
      if (disposed) return
      disposed = true
      stage.dispose()
    },
  }
}
