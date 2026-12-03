import * as Clipboard from 'expo-clipboard';
import { logger } from '@/utils/logger';

export async function copyToClipboard(text: string): Promise<boolean> {
  if (text.length === 0) {
    return false;
  }

  try {
    await Clipboard.setStringAsync(text);
    return true;
  } catch (error) {
    logger.warn('Clipboard copy failed', error);
    return false;
  }
}
