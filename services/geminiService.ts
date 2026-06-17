
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY || '' });

export const getMealInsights = async (mealName: string) => {
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `Provide a short 1-sentence "Kid-Friendly Power Fact" about this meal: "${mealName}". Focus on how it helps their body (e.g., strong bones, brain power). Keep it under 15 words.`,
    });
    return response.text;
  } catch (error) {
    console.error("Gemini Error:", error);
    return "Packed with nutrients to keep you going all day long!";
  }
};

export const getDailyQuote = async () => {
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: "Generate a short, inspiring 1-sentence quote about healthy eating or school success for kids.",
    });
    return response.text;
  } catch (error) {
    return "A healthy lunch fuels a bright mind!";
  }
};
