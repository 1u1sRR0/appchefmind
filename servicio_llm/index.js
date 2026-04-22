const amqp = require('amqplib');
const axios = require('axios');
const express = require('express');

const healthApp = express();
const HEALTH_PORT = 3001;

const MAX_RETRIES = 3;
const DLQ_NAME = 'peticiones_llm_dlq';

const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://localhost';
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llava:7b';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'TU_API_KEY_AQUI';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

let metrics = {
    messagesProcessed: 0,
    errors: 0,
    lastLatencyMs: 0
};

function limpiarBase64(imagen) {
    if (!imagen) return null;
    if (imagen.startsWith('data:image')) {
        return imagen.split(',')[1];
    }
    return imagen;
}

function extraerJSONSeguro(texto) {
    if (!texto) return null;

    try {
        return JSON.parse(texto);
    } catch (_) {}

    const bloque = texto.match(/\{[\s\S]*\}/);
    if (bloque) {
        try {
            return JSON.parse(bloque[0]);
        } catch (_) {}
    }

    const lista = texto.match(/\[[\s\S]*\]/);
    if (lista) {
        try {
            const arr = JSON.parse(lista[0]);
            return { ingredientes: arr };
        } catch (_) {}
    }

    return null;
}

async function llamarOllamaTexto(prompt) {
    const response = await axios.post(
        `${OLLAMA_URL}/api/generate`,
        {
            model: OLLAMA_MODEL,
            prompt,
            stream: false
        },
        { timeout: 300000 }
    );

    return response.data.response;
}

async function analizarConGemini(imagenBase64) {
    const imageData = limpiarBase64(imagenBase64);

    if (!imageData) {
        return { ingredientes: [], fallback: false, error: 'Imagen vacía' };
    }

    if (!GEMINI_API_KEY || GEMINI_API_KEY === 'TU_API_KEY_AQUI') {
        throw new Error('Falta GEMINI_API_KEY');
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

    const body = {
        contents: [
            {
                parts: [
                    {
                        text: `Mira esta imagen de una nevera o alimentos y detecta ingredientes visibles.

Devuelve SOLO JSON válido, sin markdown, sin explicación, con este formato exacto:
{
  "ingredientes": ["tomate", "lechuga", "leche"]
}

Usa nombres simples en español.`
                    },
                    {
                        inline_data: {
                            mime_type: 'image/jpeg',
                            data: imageData
                        }
                    }
                ]
            }
        ]
    };

    const response = await axios.post(url, body, { timeout: 60000 });

    const texto =
        response.data?.candidates?.[0]?.content?.parts
            ?.map(p => p.text || '')
            .join(' ')
            .trim() || '';

    console.log('🧪 Respuesta Gemini RAW:', texto);

    const json = extraerJSONSeguro(texto);

    if (json && Array.isArray(json.ingredientes)) {
        const ingredientes = json.ingredientes
            .map(i => String(i).trim())
            .filter(Boolean);

        return {
            ingredientes,
            fallback: false
        };
    }

    return {
        ingredientes: [],
        fallback: false,
        raw: texto
    };
}

async function generarReceta(ingredientes, contexto) {
    const prompt = `
Eres un chef experto.
Genera una receta útil, breve y realista.

Ingredientes disponibles:
${JSON.stringify(ingredientes || [])}

Contexto climático:
${contexto || 'moderado'}

Responde SOLO en JSON válido con este formato exacto:
{
  "nombre_receta": "string",
  "ingredientes_usados": ["string"],
  "ingredientes_faltantes": ["string"],
  "pasos": ["string", "string", "string"],
  "tiempo_minutos": 25,
  "calorias_aproximadas": 450
}

No añadas explicación. No uses markdown.
`;

    try {
        const texto = await llamarOllamaTexto(prompt);
        const json = extraerJSONSeguro(texto);

        if (json && json.nombre_receta) {
            return {
                nombre_receta: json.nombre_receta || 'Receta sugerida',
                ingredientes_usados: Array.isArray(json.ingredientes_usados) ? json.ingredientes_usados : [],
                ingredientes_faltantes: Array.isArray(json.ingredientes_faltantes) ? json.ingredientes_faltantes : [],
                pasos: Array.isArray(json.pasos) ? json.pasos : ['Preparar ingredientes', 'Cocinar', 'Servir'],
                tiempo_minutos: Number(json.tiempo_minutos) || 20,
                calorias_aproximadas: Number(json.calorias_aproximadas) || 400
            };
        }

        return {
            nombre_receta: 'Salteado rápido de ingredientes',
            ingredientes_usados: ingredientes || [],
            ingredientes_faltantes: [],
            pasos: [
                'Lava y prepara los ingredientes.',
                'Cocina todo en una sartén con un poco de aceite.',
                'Sirve caliente.'
            ],
            tiempo_minutos: 20,
            calorias_aproximadas: 400
        };
    } catch (error) {
        console.error('❌ Error generando receta con Ollama:', error.message);

        return {
            nombre_receta: 'Salteado rápido de ingredientes',
            ingredientes_usados: ingredientes || [],
            ingredientes_faltantes: [],
            pasos: [
                'Lava y prepara los ingredientes.',
                'Cocina todo en una sartén con un poco de aceite.',
                'Sirve caliente.'
            ],
            tiempo_minutos: 20,
            calorias_aproximadas: 400
        };
    }
}

async function iniciarServicioLLM() {
    try {
        const conexion = await amqp.connect(RABBITMQ_URL);
        const canal = await conexion.createChannel();

        const colaLLM = 'peticiones_llm';

        await canal.assertQueue(colaLLM, { durable: false });
        await canal.assertQueue(DLQ_NAME, { durable: false });

        console.log(`🤖 [Servicio LLM] Conectado a RabbitMQ en ${RABBITMQ_URL}`);
        console.log(`🧠 [Servicio LLM] Ollama en ${OLLAMA_URL}`);
        console.log(`📦 [Servicio LLM] Modelo Ollama: ${OLLAMA_MODEL}`);
        console.log(`✨ [Servicio LLM] Modelo Gemini: ${GEMINI_MODEL}`);
        console.log(`🔑 [Servicio LLM] Gemini key cargada: ${GEMINI_API_KEY && GEMINI_API_KEY !== 'TU_API_KEY_AQUI' ? 'sí' : 'no'}`);
        console.log(`📨 [Servicio LLM] Esperando peticiones en ${colaLLM}...`);

        canal.consume(colaLLM, async (msg) => {
            if (msg === null) return;

            const startedAt = Date.now();
            let respuesta = { error: 'Petición inválida' };

            try {
                const peticion = JSON.parse(msg.content.toString());
                console.log('📥 Petición LLM recibida:', peticion.accion);

                if (peticion.accion === 'analizar_foto') {
                    respuesta = await analizarConGemini(peticion.imagen);
                } else if (peticion.accion === 'generar_receta') {
                    respuesta = await generarReceta(peticion.ingredientes, peticion.contexto);
                } else {
                    throw new Error(`Acción no soportada: ${peticion.accion}`);
                }

                console.log('✅ Respuesta LLM lista para devolver:', respuesta);

                metrics.messagesProcessed += 1;
                metrics.lastLatencyMs = Date.now() - startedAt;

                if (msg.properties.replyTo) {
                    canal.sendToQueue(
                        msg.properties.replyTo,
                        Buffer.from(JSON.stringify(respuesta)),
                        { correlationId: msg.properties.correlationId }
                    );
                }

                canal.ack(msg);
            } catch (error) {
                console.error('❌ Error procesando petición LLM:', error.response?.data || error.message);

                metrics.errors += 1;
                metrics.lastLatencyMs = Date.now() - startedAt;

                const retries = Number(msg.properties.headers?.['x-retries'] || 0);

                if (retries < MAX_RETRIES) {
                    console.log(`🔁 Reintentando mensaje LLM (${retries + 1}/${MAX_RETRIES})`);

                    canal.sendToQueue(
                        colaLLM,
                        msg.content,
                        {
                            correlationId: msg.properties.correlationId,
                            replyTo: msg.properties.replyTo,
                            headers: {
                                ...msg.properties.headers,
                                'x-retries': retries + 1
                            }
                        }
                    );
                } else {
                    console.log(`☠️ Enviando mensaje a DLQ: ${DLQ_NAME}`);

                    canal.sendToQueue(
                        DLQ_NAME,
                        Buffer.from(JSON.stringify({
                            originalMessage: msg.content.toString(),
                            error: error.message,
                            failedAt: new Date().toISOString(),
                            retries
                        }))
                    );

                    if (msg.properties.replyTo) {
                        canal.sendToQueue(
                            msg.properties.replyTo,
                            Buffer.from(JSON.stringify({
                                error: 'Mensaje enviado a DLQ tras varios fallos',
                                detalle: error.message,
                                ingredientes: []
                            })),
                            { correlationId: msg.properties.correlationId }
                        );
                    }
                }

                canal.ack(msg);
            }
        });
    } catch (error) {
        console.error('❌ Error iniciando Servicio LLM:', error.message);
    }
}

healthApp.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        service: 'servicio_llm'
    });
});

healthApp.get('/metrics', (req, res) => {
    res.json({
        service: 'servicio_llm',
        ...metrics
    });
});

healthApp.get('/dlq-info', async (req, res) => {
    try {
        const conexion = await amqp.connect(RABBITMQ_URL);
        const ch = await conexion.createChannel();
        const q = await ch.assertQueue(DLQ_NAME, { durable: false });

        res.json({
            service: 'servicio_llm',
            dlq: DLQ_NAME,
            messageCount: q.messageCount
        });

        setTimeout(() => {
            ch.close().catch(() => {});
            conexion.close().catch(() => {});
        }, 200);
    } catch (error) {
        res.status(500).json({
            error: error.message
        });
    }
});

healthApp.listen(HEALTH_PORT, () => {
    console.log(`💚 Health servicio_llm en http://localhost:${HEALTH_PORT}/health`);
});

iniciarServicioLLM();