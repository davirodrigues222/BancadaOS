/**
 * Reduz o logotipo para no máximo 400 px e devolve em data URL (PNG mantém a transparência; JPG vira JPEG
 * comprimido). Fica com poucos KB e não estoura o armazenamento.
 */
export function reduzirLogo(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (arquivo.size > 2 * 1024 * 1024) {
      reject(new Error('O arquivo selecionado ultrapassa o limite de 2 MB.'));
      return;
    }
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, 400 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * escala));
      canvas.height = Math.max(1, Math.round(img.height * escala));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(arquivo.type === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível ler a imagem. Use um arquivo PNG ou JPG.'));
    };
    img.src = url;
  });
}
