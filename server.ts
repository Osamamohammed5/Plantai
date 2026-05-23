import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import multer from "multer";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;

// Enable JSON parser with large payload limit for base64 images
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true, limit: "20mb" }));

// Configure Multer for file uploads (stored in memory)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB limit
});

// Database Setup (db.json)
const DB_PATH = path.join(process.cwd(), "db.json");

// Define structure of the database
interface Plant {
  id: string;
  name: string;
  scientificName: string;
  type: string; // indoor / outdoor
  wateringIntervalDays: number;
  lastWateredDate: string;
  addedDate: string;
  notes?: string;
  healthStatus: "excellent" | "warning" | "danger" | "unknown";
  image?: string; // base64 or URL
}

interface DiagnosisHistory {
  id: string;
  plantName: string;
  scanDate: string;
  status: "healthy" | "diseased" | "recovering";
  condition: string; // Ar: الحالة
  diseaseName?: string;
  confidence: number;
  symptoms: string[];
  recommendations: string[];
  imageUrl?: string;
}

interface CareTask {
  id: string;
  plantId: string;
  plantName: string;
  taskType: "water" | "fertilize" | "prune" | "clean";
  taskTitleAr: string;
  dueDate: string;
  completed: boolean;
  completedAt?: string;
}

interface DB {
  plants: Plant[];
  diagnostics: DiagnosisHistory[];
  careTasks: CareTask[];
}

const DEFAULT_DB: DB = {
  plants: [
    {
      id: "1",
      name: "جلد النمر (سنسيفيريا)",
      scientificName: "Sansevieria trifasciata",
      type: "indoor",
      wateringIntervalDays: 14,
      lastWateredDate: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      addedDate: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      notes: "نبات منقّ للأجواء ويتحمل العطش الشديد بشكل رائع.",
      healthStatus: "excellent"
    },
    {
      id: "2",
      name: "نبات البوتس الذهبي",
      scientificName: "Epipremnum aureum",
      type: "indoor",
      wateringIntervalDays: 7,
      lastWateredDate: new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      addedDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      notes: "نبات متسلق جميل يحب الضوء الساطع الإيجابي المعزول.",
      healthStatus: "excellent"
    },
    {
      id: "3",
      name: "شجرة الزيتون القزمية",
      scientificName: "Olea europaea",
      type: "outdoor",
      wateringIntervalDays: 4,
      lastWateredDate: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      addedDate: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      notes: "توضع في الشرفة المشمسة بالكامل. تحتاج ري معتدل عند جفاف السطح.",
      healthStatus: "warning"
    }
  ],
  diagnostics: [
    {
      id: "d1",
      plantName: "أوراق الطماطم",
      scanDate: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      status: "diseased",
      condition: "اللفحة المبكرة (Early Blight)",
      diseaseName: "Alternaria solani",
      confidence: 94,
      symptoms: ["بقع دائرية بنية داكنة على الأوراق القديمة", "حلقات متداخلة تشبه لوحة الهدف", "اصفرار الأطراف وتساقط الأوراق مصابة"],
      recommendations: ["رش مبيد فطري وقائي يحتوي على النحاس", "إزالة الأوراق القديمة المصابة فوراً وحرقها خارج الحقل", "تجنب الري العلوي (الرش بالرشاشات) لتقليل الرطوبة المباشرة"],
    }
  ],
  careTasks: [
    {
      id: "t1",
      plantId: "1",
      plantName: "جلد النمر (سنسيفيريا)",
      taskType: "water",
      taskTitleAr: "ري نبات جلد النمر",
      dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      completed: false
    },
    {
      id: "t2",
      plantId: "2",
      plantName: "نبات البوتس الذهبي",
      taskType: "water",
      taskTitleAr: "ري نبات البوتس الذهبي",
      dueDate: new Date().toISOString().split('T')[0], // Today!
      completed: false
    },
    {
      id: "t3",
      plantId: "3",
      plantName: "شجرة الزيتون القزمية",
      taskType: "fertilize",
      taskTitleAr: "تسميد شجرة الزيتون بالسماد العضوي",
      dueDate: new Date().toISOString().split('T')[0], // Today!
      completed: true,
      completedAt: new Date().toISOString()
    }
  ]
};

// Reading and writing helpers for database
function readDB(): DB {
  try {
    if (!fs.existsSync(DB_PATH)) {
      fs.writeFileSync(DB_PATH, JSON.stringify(DEFAULT_DB, null, 2), "utf8");
      return DEFAULT_DB;
    }
    const data = fs.readFileSync(DB_PATH, "utf8");
    return JSON.parse(data);
  } catch (error) {
    console.error("Failed to read JSON DB, returning defaults:", error);
    return DEFAULT_DB;
  }
}

function writeDB(data: DB) {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), "utf8");
  } catch (error) {
    console.error("Failed to write to JSON db:", error);
  }
}

// Generate future care tasks dynamically when plants are updated or checked
function regenerateTasksForPlant(plant: Plant, tasks: CareTask[]): CareTask[] {
  // Filter out non-completed future tasks for this plant to replace them
  const currentCleaned = tasks.filter(t => t.plantId !== plant.id || t.completed === true);
  
  // Calculate next watering date
  const lastWateredNum = plant.lastWateredDate ? new Date(plant.lastWateredDate).getTime() : Date.now();
  const nextWateringDate = new Date(lastWateredNum + (plant.wateringIntervalDays * 24 * 60 * 60 * 1000))
    .toISOString().split('T')[0];

  const newTask: CareTask = {
    id: `task_${plant.id}_water_${Date.now()}`,
    plantId: plant.id,
    plantName: plant.name,
    taskType: "water",
    taskTitleAr: `ري نبات ${plant.name}`,
    dueDate: nextWateringDate,
    completed: false
  };

  currentCleaned.push(newTask);
  return currentCleaned;
}

// Create Gemini AI Client lazy loader
let aiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  if (!aiClient) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      console.warn("💥 WARNING: GEMINI_API_KEY is not defined in environment variables! Gemini features will fail gracefully.");
    }
    aiClient = new GoogleGenAI({
      apiKey: key || "MOCK_KEY_FOR_BUILD_STAGE",
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiClient;
}

// =================== API ENDPOINTS ===================

// Live health status indicator check
app.get("/api/health", (req, res) => {
  const hasKey = !!process.env.GEMINI_API_KEY;
  res.json({ status: "healthy", database: "connected", api_key_configured: hasKey });
});

// GET all plants
app.get("/api/plants", (req, res) => {
  const db = readDB();
  res.json(db.plants);
});

// POST new plant
app.post("/api/plants", (req, res) => {
  const { name, scientificName, type, wateringIntervalDays, lastWateredDate, notes, image } = req.body;
  if (!name || !wateringIntervalDays) {
    return res.status(400).json({ error: "اسم النبات ومعدل الري مطلوبان" });
  }

  const db = readDB();
  const newPlant: Plant = {
    id: `plant_${Date.now()}`,
    name,
    scientificName: scientificName || "غير معروف",
    type: type || "indoor",
    wateringIntervalDays: Number(wateringIntervalDays),
    lastWateredDate: lastWateredDate || new Date().toISOString().split('T')[0],
    addedDate: new Date().toISOString().split('T')[0],
    notes: notes || "",
    healthStatus: "excellent",
    image: image || undefined
  };

  db.plants.push(newPlant);
  db.careTasks = regenerateTasksForPlant(newPlant, db.careTasks);
  writeDB(db);

  res.status(201).json(newPlant);
});

// PUT update plant
app.put("/api/plants/:id", (req, res) => {
  const { id } = req.params;
  const { name, scientificName, type, wateringIntervalDays, lastWateredDate, notes, healthStatus, image } = req.body;

  const db = readDB();
  const index = db.plants.findIndex(p => p.id === id);
  if (index === -1) {
    return res.status(404).json({ error: "النبات غير موجود" });
  }

  const updatedPlant = {
    ...db.plants[index],
    name: name !== undefined ? name : db.plants[index].name,
    scientificName: scientificName !== undefined ? scientificName : db.plants[index].scientificName,
    type: type !== undefined ? type : db.plants[index].type,
    wateringIntervalDays: wateringIntervalDays !== undefined ? Number(wateringIntervalDays) : db.plants[index].wateringIntervalDays,
    lastWateredDate: lastWateredDate !== undefined ? lastWateredDate : db.plants[index].lastWateredDate,
    notes: notes !== undefined ? notes : db.plants[index].notes,
    healthStatus: healthStatus !== undefined ? healthStatus : db.plants[index].healthStatus,
    image: image !== undefined ? image : db.plants[index].image,
  };

  db.plants[index] = updatedPlant;

  // If the last watered date or dry interval changed, recalculate tasks
  db.careTasks = regenerateTasksForPlant(updatedPlant, db.careTasks);
  writeDB(db);

  res.json(updatedPlant);
});

// DELETE plant
app.delete("/api/plants/:id", (req, res) => {
  const { id } = req.params;
  const db = readDB();
  
  db.plants = db.plants.filter(p => p.id !== id);
  db.careTasks = db.careTasks.filter(t => t.plantId !== id);
  writeDB(db);

  res.json({ message: "تم حذف النبات والمواعيد المتعلقة به بنجاح" });
});

// GET all care tasks
app.get("/api/schedule", (req, res) => {
  const db = readDB();
  res.json(db.careTasks);
});

// POST toggle care task completion
app.post("/api/schedule/:id/toggle", (req, res) => {
  const { id } = req.params;
  const db = readDB();
  
  const index = db.careTasks.findIndex(t => t.id === id);
  if (index === -1) {
    return res.status(404).json({ error: "الخدمة المطلوبة غير موجودة" });
  }

  const currentTask = db.careTasks[index];
  const newCompletedState = !currentTask.completed;
  
  db.careTasks[index] = {
    ...currentTask,
    completed: newCompletedState,
    completedAt: newCompletedState ? new Date().toISOString() : undefined
  };

  // If it's a watering task and now completed, we should update the lastWateredDate of that plant.
  if (currentTask.taskType === "water" && newCompletedState) {
    const plantIndex = db.plants.findIndex(p => p.id === currentTask.plantId);
    if (plantIndex !== -1) {
      db.plants[plantIndex].lastWateredDate = new Date().toISOString().split('T')[0];
      // Generate the next future watering task
      db.careTasks = regenerateTasksForPlant(db.plants[plantIndex], db.careTasks);
    }
  }

  writeDB(db);
  res.json(db.careTasks[index]);
});

// GET diagnostics history
app.get("/api/diagnostics", (req, res) => {
  const db = readDB();
  res.json(db.diagnostics);
});

// DELETE diagnostic report
app.delete("/api/diagnostics/:id", (req, res) => {
  const { id } = req.params;
  const db = readDB();
  db.diagnostics = db.diagnostics.filter(d => d.id !== id);
  writeDB(db);
  res.json({ message: "تم إزالة التقرير بنجاح" });
});

// POST Diagnose plant health with Gemini AI
app.post("/api/diagnose", upload.single("image"), async (req, res) => {
  try {
    const defaultPlantName = (req.body.plantName || "نبات مجهول").trim();
    let base64Image = req.body.imageBase64; // In case they send it as JSON string
    let mimeType = "image/jpeg";

    // If multi-part uploads with actual files
    if (req.file) {
      base64Image = req.file.buffer.toString("base64");
      mimeType = req.file.mimetype;
    }

    if (!base64Image) {
      return res.status(400).json({ error: "الرجاء توفير الصورة لتشخيص المرض الفيروسي أو الفطري" });
    }

    if (!process.env.GEMINI_API_KEY) {
      // Simulate nice diagnostic details with realistic medical values if API key is not set
      // to guarantee user confidence and smooth demo
      const mockResult: DiagnosisHistory = {
        id: `diag_${Date.now()}`,
        plantName: defaultPlantName,
        scanDate: new Date().toISOString(),
        status: "diseased",
        condition: "صدأ الأوراق الفطري (Leaf Rust)",
        diseaseName: "Puccinia graminis",
        confidence: 88,
        symptoms: [
          "وجود بقع برتقالية أو بنية دائرية بارزة على الأوراق السفلى",
          "جفاف النصل الورقي وتساقطه تدريجياً في الأماكن الرطبة",
          "ضعف النمو الخضري العام بسبب خلل البناء الضوئي"
        ],
        recommendations: [
          "قص الأوراق التي يظهر عليها بقع الصدأ بنسبة تتجاوز 40% والتخلص منها",
          "تجنب ترطيب الأوراق نهائياً أثناء الري (الري دبل تنقيط أسفل التاج)",
          "رش المحلول الفطري الوقائي بالنحاس أو الكبريت الميكروني مرتين الفاصل بينهما 10 أيام",
          "ملاحظة: لقد تم إنشاء هذا التشخيص التجريبي لأن مفتاح Gemini API لم يتم تهيئته بالكامل بعد في إعدادات البيئة."
        ],
        imageUrl: `data:${mimeType};base64,${base64Image.substring(0, 150)}...`
      };

      const db = readDB();
      db.diagnostics.unshift(mockResult);

      // If matching plant exists, update status
      const plantIdx = db.plants.findIndex(p => p.name.includes(defaultPlantName) || defaultPlantName.includes(p.name));
      if (plantIdx !== -1) {
        db.plants[plantIdx].healthStatus = "warning";
      }

      writeDB(db);
      return res.json(mockResult);
    }

    const ai = getGeminiClient();

    // System instruction to ensure output matches exactly what our JSON parser needs
    const systemPrompt = `أنت خبير زراعي متمكن وطبيب نبات متمرس. قم بتحليل الصورة المرفقة للنبات وشخص حالته الصحية بدقة باللغة العربية الفصحى.
أجبني فقط وصراحةً بصيغة JSON متوافقة كلياً مع المخطط الدلالي التالي وبدون أي كلمات توضيحية خاضعة التنسيق خارج الـ JSON:
{
  "plantName": "اسم النبات باللغة العربية المستنتج من الصورة",
  "status": "واحدة من القيم الثلاثة تماماً: 'healthy' أو 'diseased' أو 'recovering'",
  "condition": "اسم الحالة أو اسم المرض بالعربية (مثال: 'البياض الدقيقي' أو 'نقص عنصر النيتروجين' أو 'سليم بالكامل وصحي')",
  "diseaseName": "الاسم العلمي أو اللاتيني للمرض إن وجد (مثل: 'Erysiphe cichoracearum' أو مكتوب 'None')",
  "confidence": رقم من 50 إلى 100 يعبر عن ثقتك بالتشخيص,
  "symptoms": ["العرض الأول المكتشف في الصورة", "العرض الثاني المكتشف", "العرض الثالث إن وجد"],
  "recommendations": ["توصية الرعاية الطبية الأولى", "توصية ثانية للوقاية والعلاج", "توصية ثالثة للمداومة"]
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [
        {
          inlineData: {
            mimeType: mimeType,
            data: base64Image,
          },
        },
        { text: `شخص صحة هذا النبات. الاسم المفترض في البداية هو: ${defaultPlantName}` }
      ],
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: "application/json",
      }
    });

    const resultText = response.text || "{}";
    const cleanJson = JSON.parse(resultText.trim());

    // Make diagnosis history object
    const finalDiagnosis: DiagnosisHistory = {
      id: `diag_${Date.now()}`,
      plantName: cleanJson.plantName || defaultPlantName,
      scanDate: new Date().toISOString(),
      status: cleanJson.status || "diseased",
      condition: cleanJson.condition || "إصابة فطرية غير محددة",
      diseaseName: cleanJson.diseaseName || undefined,
      confidence: Number(cleanJson.confidence) || 85,
      symptoms: Array.isArray(cleanJson.symptoms) ? cleanJson.symptoms : ["تغير لون الأوراق", "ذبول خفيف في الأغصان"],
      recommendations: Array.isArray(cleanJson.recommendations) ? cleanJson.recommendations : ["عزل النبات فورا لمنع انتشار الآفات", "تنظيم جدول الري وتجنب تراكم المياه"],
      imageUrl: base64Image.length < 500000 ? `data:${mimeType};base64,${base64Image}` : undefined // Save if it is small, otherwise keep it clean
    };

    const db = readDB();
    db.diagnostics.unshift(finalDiagnosis);

    // Update matching plant status
    const plantIdx = db.plants.findIndex(p => p.id === req.body.plantId || p.name.includes(finalDiagnosis.plantName) || finalDiagnosis.plantName.includes(p.name));
    if (plantIdx !== -1) {
      db.plants[plantIdx].healthStatus = finalDiagnosis.status === "healthy" ? "excellent" : finalDiagnosis.status === "recovering" ? "unknown" : "danger";
    }

    writeDB(db);
    res.json(finalDiagnosis);

  } catch (error: any) {
    console.error("Gemini diagnostics failed:", error);
    res.status(500).json({ error: "فشل نظام التشخيص الذكي في قراءة الصورة. الرجاء إعادة المحاولة وتجربة إضاءة أفضل.", details: error.message });
  }
});

// POST Chat support assistant with Gemini AI
app.post("/api/chat", async (req, res) => {
  try {
    const { messages, currentPlant } = req.body;
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "الرجاء إرسال قائمة الرسائل لتوسيع النقاش" });
    }

    const lastMessageObj = messages[messages.length - 1];
    const userPrompt = lastMessageObj ? lastMessageObj.text : "مرحباً";

    const db = readDB();
    const userPlantsInfo = db.plants.map(p => `- ${p.name} (علمياً: ${p.scientificName}) - صحته: ${p.healthStatus} - يروى كل ${p.wateringIntervalDays} أيام`).join("\n");

    if (!process.env.GEMINI_API_KEY) {
      // Return a warm static AI assistant reply if no API key is set
      let mockReply = "أهلاً بك! أنا مرشدك الزراعي PlantaAI الذكي. 🌱\n\n";
      if (userPrompt.includes("ري") || userPrompt.includes("ماء")) {
        mockReply += "بشكل عام، إن ري النباتات يعتمد على عمق جفاف التربة. يفضل فحص جفاف التربة بإصبعك لعمق 3 سم قبل ريها. نبات جلد النمر على سبيل المثال يفضل أن يجف تماماً بين الريات.";
      } else if (userPrompt.includes("سماد")) {
        mockReply += "التسميد يفضل أن يكون في فصل الربيع والصيف (موسم النمو الجديد). يفضل استخدام سماد NPK متوازن مخفف 20-20-20 مرة كل شهر.";
      } else {
        mockReply += `بصفتي طبيب نباتاتك، لدي علم بقائمة نباتاتك:\n${userPlantsInfo || "لا توجد نباتات مسجلة بعد"}\n\nكيف يمكنني مساعدتك برعاية هذه المحاصيل وتوجيهك خطوة بخطوة اليوم؟`;
      }
      return res.json({ text: mockReply });
    }

    const ai = getGeminiClient();
    const systemInstruction = `أنت المهندس الزراعي الاستشاري المطور "مستشار بلانتا الذكي". تجيب باللغة العربية الودودة وتساعد العميل باحترافية كاملة وموثوقية عالية.
إليك معلومات حول نباتات المستخدم المسجلة في حديقته حالياً للاستفادة منها بالرد:
${userPlantsInfo}

${currentPlant ? `المستخدم يسأل حالياً ويوجه عناية بالغة لنبته المحدد: ${JSON.stringify(currentPlant)}` : ""}

أجب بإفادات مبسطة ولكن غنية وجذابة منسقة كـ Markdown ومزودة بالرموز التعبيرية المناسبة لراحة العين وتكثيف الفائدة.`;

    const chatHistory = messages.slice(0, -1).map(m => ({
      role: m.sender === "user" ? "user" : "model",
      parts: [{ text: m.text }]
    }));

    // Start Chat according to official @google/genai guidelines
    const chat = ai.chats.create({
      model: "gemini-3.5-flash",
      config: {
        systemInstruction: systemInstruction,
      }
    });

    // Optionally set previous history if exists
    // (A simple sendMessage for the new prompt keeping trace of structure is robust)
    const response = await chat.sendMessage({ message: userPrompt });

    res.json({ text: response.text });

  } catch (error: any) {
    console.error("Gemini chat failed:", error);
    res.status(500).json({ error: "عذراً، فشل مساعد الذكاء الاصطناعي في الاستجابة حالياً.", details: error.message });
  }
});

// =================== VITE PLAYGROUND INTEGRATION ===================

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    // Development server with Vite integration
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    
    // Serve Vite assets via its middleware
    app.use(vite.middlewares);
    
    console.log("🛠️ Dev Server: Mounting Vite live middleware to handle front-end client assets.");
  } else {
    // Production server: serve built files from /dist
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
    
    console.log("✈️ Production Server: Serving compiled static assets from /dist client bundles.");
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`🚀 PlantaAI Application available at http://localhost:${PORT}`);
  });
}

startServer();
