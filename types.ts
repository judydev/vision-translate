export interface BoundingBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface TranslatedItem {
  id: string; // Unique identifier for React lists/editing
  original_text: string;
  translated_text: string;
  detected_language: string;
  box_2d: number[]; // [ymin, xmin, ymax, xmax] from 0 to 1000
  text_color?: string;
  background_color?: string;
  font_size?: number; // Size in pt, default provided in service/app
}

export interface FrameData {
  timestamp: number;
  items: TranslatedItem[];
}

export enum AppState {
  IDLE = 'IDLE',
  ANALYZING = 'ANALYZING', // Single frame
  PROCESSING = 'PROCESSING', // Full video batch
  EXPORTING = 'EXPORTING', // Recording canvas
  PLAYING = 'PLAYING',
  PAUSED = 'PAUSED',
}

export enum TargetLanguage {
  ENGLISH = 'English',
  SPANISH = 'Spanish',
  FRENCH = 'French',
  GERMAN = 'German',
  JAPANESE = 'Japanese',
  KOREAN = 'Korean',
  CHINESE = 'Chinese (Simplified)',
}