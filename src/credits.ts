export interface Credit {
  name: string
  role: string
  license?: string
  url?: string
}

export const CREDITS: Record<string, Credit[]> = {
  Libraries: [
    { name: 'three', role: '3D graphics', license: 'MIT', url: 'https://threejs.org/' },
    { name: '@react-three/fiber', role: 'three.js in React', license: 'MIT', url: 'https://github.com/pmndrs/react-three-fiber' },
    { name: '@dimforge/rapier3d-compat', role: 'physics (Rapier)', license: 'Apache-2.0', url: 'https://rapier.rs/' },
    { name: 'react', role: 'user interface', license: 'MIT', url: 'https://react.dev/' },
    { name: 'react-dom', role: 'user interface', license: 'MIT', url: 'https://react.dev/' },
  ],
  Tools: [
    { name: 'vite', role: 'dev server and build', license: 'MIT', url: 'https://vite.dev/' },
    { name: '@vitejs/plugin-react', role: 'React support for Vite', license: 'MIT', url: 'https://github.com/vitejs/vite-plugin-react' },
    { name: 'typescript', role: 'language', license: 'Apache-2.0', url: 'https://www.typescriptlang.org/' },
    { name: '@gltf-transform/core', role: 'model processing', license: 'MIT', url: 'https://gltf-transform.dev/' },
    { name: '@gltf-transform/extensions', role: 'model processing', license: 'MIT', url: 'https://gltf-transform.dev/' },
    { name: '@gltf-transform/functions', role: 'model processing', license: 'MIT', url: 'https://gltf-transform.dev/' },
    { name: 'meshoptimizer', role: 'model simplification and packing', license: 'MIT', url: 'https://github.com/zeux/meshoptimizer' },
    { name: 'sharp', role: 'texture processing', license: 'Apache-2.0', url: 'https://sharp.pixelplumbing.com/' },
    { name: '@types/node', role: 'type definitions', license: 'MIT', url: 'https://github.com/DefinitelyTyped/DefinitelyTyped' },
    { name: '@types/react', role: 'type definitions', license: 'MIT', url: 'https://github.com/DefinitelyTyped/DefinitelyTyped' },
    { name: '@types/react-dom', role: 'type definitions', license: 'MIT', url: 'https://github.com/DefinitelyTyped/DefinitelyTyped' },
    { name: '@types/three', role: 'type definitions', license: 'MIT', url: 'https://github.com/DefinitelyTyped/DefinitelyTyped' },
    { name: 'Blender', role: 'rigging the characters', url: 'https://www.blender.org/' },
    { name: 'ComfyUI', role: 'exporting the 3D models', url: 'https://www.comfy.org/' },
    { name: 'Blender', role: 'modelling the train station and Simpang Lima', license: 'GPL-3.0', url: 'https://www.blender.org/' },
    { name: 'GFPGAN', role: 'sharpening the faces', license: 'Apache-2.0', url: 'https://github.com/TencentARC/GFPGAN' },
    { name: 'Real-ESRGAN', role: 'enlarging the reference pictures', license: 'BSD-3-Clause', url: 'https://github.com/xinntao/Real-ESRGAN' },
    { name: 'Claude Code', role: 'programming', url: 'https://claude.com/claude-code' },
  ],
  // Only what the files themselves say. Sound credits are the names in the original file names.
  Assets: [
    { name: 'Slamet', role: '3D model, exported from ComfyUI, repainted from a reference picture' },
    { name: 'Jeroen, Lethabo, Takeshi, Khaled', role: '3D models, exported from ComfyUI, repainted from reference pictures' },
    { name: 'Hoodie Guy, Clown Man, Black Mask, Beanie Guy, Black Hat', role: '3D models, exported from ComfyUI, repainted from reference pictures' },
    // The licence asks for the title of the photo, so the real name of the pistol stays here.
    { name: '9mm Pistol', role: '3D model, exported from ComfyUI, after the photo "Glock 17" by Askild Antonsen (background removed, turned into 3D)', license: 'CC BY 2.0', url: 'https://commons.wikimedia.org/wiki/File:Glock_17_(6825676904)_%D0%B1%D0%B5%D0%B7_%D1%84%D0%BE%D0%BD%D0%B0.jpg' },
    { name: 'Smoke grenade', role: '3D model, exported from ComfyUI, after a photo on Wikipedia (repainted, markings removed)' },
    { name: 'Flash grenade, US-556A2, Type-47, Scout .308', role: '3D models, exported from ComfyUI, after photos on Wikipedia (repainted, markings removed)' },
    { name: 'Vektor-91, Alpen-556, Volga-30, Tundra-SR', role: '3D models, exported from ComfyUI (repainted, markings removed)' },
    { name: 'Hand grenade', role: '3D model, exported from ComfyUI, after a photo on Wikipedia (repainted, markings removed)' },
    { name: 'Hands', role: 'hands and arms of the MakeHuman base mesh, by the MakeHuman team', license: 'CC0 1.0', url: 'https://github.com/makehumancommunity/makehuman' },
    { name: 'tg_garden1, tg_garden2, tg_garden3', role: 'maps' },
    { name: 'wz_desert1, wz_desert2', role: 'maps' },
    { name: 'wz_train1', role: 'map, modelled in Blender after two reference pictures, with the textures listed here' },
    { name: 'wz_simpang-lima1', role: 'map, modelled in Blender after two reference pictures, with the textures listed here' },
    { name: 'wz_italy1', role: 'map, modelled in Blender after two reference pictures, with the textures listed here' },
    { name: 'Patchy grass', role: 'ground texture, ambientCG Ground037', license: 'CC0', url: 'https://ambientcg.com/view?id=Ground037' },
    { name: 'Mossy cobblestone', role: 'path texture, ambientCG PavingStones138', license: 'CC0', url: 'https://ambientcg.com/view?id=PavingStones138' },
    { name: 'Moss on roof tiles', role: 'wall texture by Meshy AI', license: 'CC0', url: 'https://www.meshy.ai/' },
    { name: 'Concrete, crumbling plaster and brick, brick, pavers, gravel, diamond plate, rust, teak, timber', role: 'textures of wz_train1, wz_simpang-lima1 and wz_italy1, retouched' },
    { name: 'Tree leaves, oak bark, rock face, mossy concrete, stucco, painted plaster', role: 'textures of wz_simpang-lima1 and wz_italy1, retouched' },
    { name: 'Corrugated steel, painted metal, plaster, rusty steel, teak, timber', role: 'textures of the containers, crates, drums and barriers' },
    { name: 'Barlow Condensed', role: 'typeface by Jeremy Tribby', license: 'OFL-1.1', url: 'https://github.com/jpt/barlow' },
    { name: 'Rubik Spray Paint', role: 'typeface of the graffiti by NaN', license: 'OFL-1.1', url: 'https://github.com/NaN-xyz/Rubik-Filtered' },
    { name: 'Character motions', role: 'Mixamo', url: 'https://www.mixamo.com/' },
    { name: 'Pistol shot', role: 'sound by mrfriend' },
    { name: 'Pistol reload', role: 'sound by freesound_community' },
    { name: 'Jump landing', role: 'sound by freesound_community' },
    { name: 'Running', role: 'sound by freeeverythingxx' },
    { name: 'Walking', role: 'sound by creatorshome' },
    { name: 'Water steps', role: 'sound by sspsurvival' },
  ],
}
