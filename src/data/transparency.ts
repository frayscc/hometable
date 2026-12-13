export function transparent(img: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 48
  canvas.getContext('2d')!.drawImage(img, 0, 0, 48, 48)
  return alpha(canvas)
}
export function alpha(canvas: HTMLCanvasElement) {
  const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true
  return false
}
