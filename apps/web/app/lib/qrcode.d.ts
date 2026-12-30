declare module "qrcode" {
  /** Renders the supplied URI directly to a local canvas. */
  export function toCanvas(canvas:HTMLCanvasElement,value:string,options:{width:number;margin:number}):Promise<void>;
}
