import * as ImagePicker from 'expo-image-picker';

export async function chooseProfilePhoto(): Promise<string | undefined> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.25,
    base64: true,
  });
  if (result.canceled) return;
  const base64 = result.assets[0]?.base64;
  if (!base64 || base64.length > 299_975) {
    throw new Error('Choose a smaller photo or crop it closer.');
  }
  return 'data:image/jpeg;base64,' + base64;
}
