import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

/** Address of a file in `public`. Also right when the game is hosted in a folder, such as example.com/fire-blow/. */
export const asset = (path: string) => `${import.meta.env.BASE_URL}${path}`

/** Reads the models of `public` and the packed ones that `npm run build` makes of them (`scripts/compact.ts`). */
export class ModelLoader extends GLTFLoader {
  constructor(...args: ConstructorParameters<typeof GLTFLoader>) {
    super(...args)
    this.setMeshoptDecoder(MeshoptDecoder)
  }
}
