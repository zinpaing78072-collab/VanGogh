declare module "butterchurn" {
  export interface ButterchurnVisualizer {
    connectAudio(node: AudioNode): void;
    disconnectAudio?(node?: AudioNode): void;
    loadPreset(preset: object): void;
    render(): void;
    setRendererSize?(
      width: number,
      height: number,
      options?: { pixelRatio?: number; textureRatio?: number }
    ): void;
    setSize?(width: number, height: number): void;
  }

  export interface ButterchurnOptions {
    width: number;
    height: number;
    pixelRatio?: number;
    meshWidth?: number;
    meshHeight?: number;
  }

  const butterchurn: {
    createVisualizer(
      context: AudioContext,
      canvas: HTMLCanvasElement,
      options: ButterchurnOptions
    ): ButterchurnVisualizer;
  };

  export default butterchurn;
}

declare module "butterchurn-presets/lib/butterchurnPresetsMinimal.min.js" {
  export interface ButterchurnPresetModule {
    getPresets(): Record<string, object>;
  }

  const presets: ButterchurnPresetModule;
  export default presets;
}
