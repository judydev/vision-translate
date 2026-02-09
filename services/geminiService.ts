import { GoogleGenAI, Schema, Type } from "@google/genai";
import { TranslatedItem } from "../types";

// Using gemini-2.0-flash-exp for superior vision processing speed and bounding box accuracy
const MODEL_NAME = "gemini-2.0-flash-exp";

const translationSchema: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      original_text: { type: Type.STRING, description: "The original detected text in the image." },
      translated_text: { type: Type.STRING, description: "The text translated into the target language." },
      detected_language: { type: Type.STRING, description: "The language detected." },
      box_2d: {
        type: Type.ARRAY,
        items: { type: Type.INTEGER },
        description: "Bounding box in [ymin, xmin, ymax, xmax] format, normalized to 1000.",
      },
      text_color: { type: Type.STRING, description: "Estimated hex color of the text (e.g. #FFFFFF)." },
      background_color: { type: Type.STRING, description: "Estimated hex color of the background behind the text to cover it (e.g. #000000)." },
    },
    required: ["original_text", "translated_text", "detected_language", "box_2d"],
  },
};

const videoTranslationSchema: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      timestamp_sec: { type: Type.STRING, description: "The timestamp in seconds (e.g. '1.5') where this text appears relative to the video start." },
      original_text: { type: Type.STRING, description: "The original detected text." },
      translated_text: { type: Type.STRING, description: "The translated text." },
      detected_language: { type: Type.STRING, description: "The language detected." },
      box_2d: {
        type: Type.ARRAY,
        items: { type: Type.INTEGER },
        description: "Bounding box [ymin, xmin, ymax, xmax], normalized to 1000.",
      },
      text_color: { type: Type.STRING, description: "Hex color of text." },
      background_color: { type: Type.STRING, description: "Hex color of background." },
    },
    required: ["timestamp_sec", "original_text", "translated_text", "detected_language", "box_2d"],
  },
};

export const analyzeFrame = async (
  base64Image: string,
  targetLanguage: string
): Promise<TranslatedItem[]> => {
  if (!process.env.API_KEY) {
    throw new Error("API Key is missing. Please set the API_KEY environment variable.");
  }

  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

  const prompt = `
    Analyze this video frame.
    1. Detect all visible text that is NOT in ${targetLanguage}.
    2. Translate the detected text into ${targetLanguage}.
    3. Return the bounding box for each text block.
    4. Estimate the dominant TEXT COLOR (hex) and the immediate BACKGROUND COLOR (hex) of the text bounding box. This is crucial for creating a seamless overlay that covers the original text.
    5. Ignore text that is already in ${targetLanguage}.
    6. Preserve semantic meaning and tone (e.g. casual vs formal).
    7. If no text needs translation, return an empty array.
  `;

  try {
    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: {
        parts: [
          { inlineData: { mimeType: "image/jpeg", data: base64Image } },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: translationSchema,
        temperature: 0.1, // Low temperature for factual OCR/Translation
      },
    });

    const text = response.text;
    if (!text) return [];

    const rawData = JSON.parse(text);
    
    // Enrich with IDs and dynamic font size
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: TranslatedItem[] = rawData.map((item: any) => {
      let [ymin, xmin, ymax, xmax] = item.box_2d;

      // Padding Logic:
      // Expand width significantly (15% per side) to fit longer translations.
      // Expand height slightly (5% per side) to cover original text fully without drifting too far.
      const height = ymax - ymin;
      const width = xmax - xmin;
      
      const wPad = Math.max(10, Math.floor(width * 0.15));
      const hPad = Math.max(5, Math.floor(height * 0.05));

      ymin = Math.max(0, ymin - hPad);
      ymax = Math.min(1000, ymax + hPad);
      xmin = Math.max(0, xmin - wPad);
      xmax = Math.min(1000, xmax + wPad);
      
      const newHeight = ymax - ymin;

      // Heuristic: Font size roughly 30% of box height provides good fit for captions (allows ~2 lines)
      const dynamicFontSize = Math.max(10, Math.floor(newHeight * 0.3));
      
      return {
        ...item,
        id: Math.random().toString(36).substring(2, 9) + Date.now().toString(36),
        box_2d: [ymin, xmin, ymax, xmax],
        font_size: dynamicFontSize
      };
    });

    return data;
  } catch (error) {
    console.error("Gemini Vision Analysis Error:", error);
    return [];
  }
};

export interface VideoTranslatedItem extends TranslatedItem {
  timestamp_sec: number;
}

export const analyzeVideoClip = async (
  base64Video: string,
  targetLanguage: string
): Promise<VideoTranslatedItem[]> => {
  if (!process.env.API_KEY) {
    throw new Error("API Key is missing.");
  }

  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

  const prompt = `
    Analyze this video clip.
    1. Detect all visible text that is NOT in ${targetLanguage}.
    2. Translate the detected text into ${targetLanguage}.
    3. Provide the 'timestamp_sec' (in seconds) for when each specific text block first appears clearly.
    4. Return the bounding box for each text block.
    5. Estimate text and background colors for overlay.
    6. Ignore text already in ${targetLanguage}.
    7. Return an empty array if no text found.
  `;

  try {
    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: {
        parts: [
          { inlineData: { mimeType: "video/mp4", data: base64Video } },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: videoTranslationSchema,
        temperature: 0.1,
      },
    });

    const text = response.text;
    if (!text) return [];

    const rawData = JSON.parse(text);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: VideoTranslatedItem[] = rawData.map((item: any) => {
      let [ymin, xmin, ymax, xmax] = item.box_2d;

      // Padding Logic (Same as above)
      const height = ymax - ymin;
      const width = xmax - xmin;
      
      const wPad = Math.max(10, Math.floor(width * 0.15));
      const hPad = Math.max(5, Math.floor(height * 0.05));

      ymin = Math.max(0, ymin - hPad);
      ymax = Math.min(1000, ymax + hPad);
      xmin = Math.max(0, xmin - wPad);
      xmax = Math.min(1000, xmax + wPad);

      const newHeight = ymax - ymin;
      // Heuristic: Font size roughly 30% of box height provides good fit for captions
      const dynamicFontSize = Math.max(10, Math.floor(newHeight * 0.3));

      return {
        ...item,
        id: Math.random().toString(36).substring(2, 9) + Date.now().toString(36),
        box_2d: [ymin, xmin, ymax, xmax],
        font_size: dynamicFontSize,
        timestamp_sec: parseFloat(item.timestamp_sec) || 0
      };
    });

    return data;

  } catch (error) {
    console.error("Gemini Video Analysis Error:", error);
    return [];
  }
};
