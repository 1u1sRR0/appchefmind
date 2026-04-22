const express = require('express');
const amqp = require('amqplib');
const axios = require('axios');

const app = express();

app.use(express.json({ limit: '50mb' }));
app.use(express.static('public'));
app.use('/static', express.static('public'));

let canal;

async function conectarRabbitMQ() {
    try {
        const conexion = await amqp.connect('amqp://localhost');
        canal = await conexion.createChannel();
        console.log("🛎️  [API Gateway] Conectado al tablón de anuncios (RabbitMQ).");
    } catch (error) {
        console.error("❌ Error conectando a RabbitMQ:", error);
    }
}

function crearTokenSimple(username) {
    return `token-${username}-${Date.now()}`;
}

function hacerPeticion(colaDestino, datos) {
    return new Promise(async (resolve, reject) => {
        const buzonRespuesta = await canal.assertQueue('', { exclusive: true });
        const ticket = Math.random().toString();

        const timeout = setTimeout(() => {
            try {
                canal.deleteQueue(buzonRespuesta.queue);
            } catch (_) {}
            reject(new Error("⏳ El Chef está tardando mucho..."));
        }, 240000);

        canal.consume(
            buzonRespuesta.queue,
            (mensaje) => {
                if (mensaje === null) return;

                if (mensaje.properties.correlationId === ticket) {
                    clearTimeout(timeout);

                    try {
                        const respuesta = JSON.parse(mensaje.content.toString());
                        resolve(respuesta);
                    } catch (err) {
                        reject(new Error("Respuesta inválida desde " + colaDestino));
                    }

                    try {
                        canal.deleteQueue(buzonRespuesta.queue);
                    } catch (_) {}
                }
            },
            { noAck: true }
        );

        canal.sendToQueue(colaDestino, Buffer.from(JSON.stringify(datos)), {
            correlationId: ticket,
            replyTo: buzonRespuesta.queue
        });
    });
}

// REGISTRO
app.post('/api/auth/register', async (req, res) => {
    console.log("🛎️  [Auth] Intento de registro:", req.body.username);

    try {
        const respuesta = await hacerPeticion('gestion_usuarios', {
            accion: 'registrar',
            datos: req.body
        });

        if (respuesta.success) {
            return res.json({
                success: true,
                message: respuesta.message || "Usuario registrado con éxito"
            });
        }

        return res.status(400).json({
            error: respuesta.message || "No se pudo registrar el usuario"
        });
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }
});

// LOGIN
app.post('/api/auth/login', async (req, res) => {
    console.log("🛎️  [Auth] Intento de login:", req.body.username);

    try {
        const respuesta = await hacerPeticion('gestion_usuarios', {
            accion: 'login',
            datos: req.body
        });

        if (respuesta.success && respuesta.user) {
            return res.json({
                success: true,
                token: crearTokenSimple(respuesta.user.username),
                user: respuesta.user
            });
        }

        return res.status(401).json({
            error: respuesta.message || "Credenciales incorrectas"
        });
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }
});

// HISTORIAL
app.get('/api/history', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.replace('Bearer ', '').trim();

    if (!token) {
        return res.status(401).json({ error: 'No autorizado' });
    }

    try {
        const respuesta = await hacerPeticion('gestion_historial', {
            accion: 'obtener_historial'
        });

        console.log('🧪 HISTORIAL DEVUELTO POR BD:', respuesta);

        return res.json({
            history: respuesta.history || []
        });
    } catch (err) {
        console.error('❌ Error cargando historial:', err.message);
        return res.status(500).json({ error: err.message });
    }
});

// ANALIZAR IMAGEN + RECETA
app.post('/api/chef/analyze', async (req, res) => {
    const { image, location, username } = req.body;
    console.log(`\n🛎️  ¡Petición de ${username || 'Invitado'} recibida!`);

    try {
        // A. Analizar imagen
        const analisis = await hacerPeticion('peticiones_llm', {
            accion: 'analizar_foto',
            imagen: image
        });

        console.log("   -> Consultando clima...");
        const lat = typeof location === 'object' && location?.lat ? location.lat : 40.41;
        const lon = typeof location === 'object' && location?.lon ? location.lon : -3.70;

        // B. Consultar clima
        const clima = await hacerPeticion('peticiones_clima', {
            lat,
            lon
        });

        console.log("   -> El Chef está cocinando la idea...");

        // C. Generar receta
        const receta = await hacerPeticion('peticiones_llm', {
            accion: 'generar_receta',
            ingredientes: analisis.ingredientes || [],
            contexto: clima.recomendacion || clima.description || 'moderado'
        });

        console.log("   -> Buscando dónde comprar...");

        // D. Buscar tiendas
        const tiendas = await hacerPeticion('peticiones_mapas', {
            lat,
            lon
        });

        console.log("   -> Guardando en la base de datos...");

        // E. Guardar historial
        canal.sendToQueue('guardar_historial', Buffer.from(JSON.stringify({
            usuario: username || 'anonimo',
            ingredientes: analisis.ingredientes || [],
            receta_sugerida: receta.nombre_receta || 'Receta de ChefMind',
            clima: clima.description || clima.recomendacion || 'moderado'
        })));

        console.log('🧪 ANALISIS LLM:', analisis);
        console.log('🧪 CLIMA:', clima);
        console.log('🧪 RECETA:', receta);
        console.log('🧪 TIENDAS:', tiendas);

        // F. RESPUESTA CON FORMATO QUE APP.JS ENTIENDE
        return res.json({
            success: true,

            weather: clima,

            imageAnalysis: {
                ingredientes: analisis.ingredientes || []
            },

            ingredientes: analisis.ingredientes || [],

            recipe: {
                nombre_receta: receta.nombre_receta || 'Receta de ChefMind',
                ingredientes_usados: receta.ingredientes_usados || [],
                ingredientes_faltantes: receta.ingredientes_faltantes || [],
                pasos: receta.pasos || [],
                tiempo_minutos: receta.tiempo_minutos || 20,
                calorias_aproximadas: receta.calorias_aproximadas || 400
            },

            shops: (tiendas.tiendas || []).map(t => ({
                name: t.nombre || 'Supermercado',
                address: t.direccion || 'Dirección no disponible',
                distance: t.distancia || 0
            }))
        });

    } catch (error) {
        console.error("❌ Error en la orquestación:", error);
        return res.status(500).json({ error: "Hubo un problema al procesar tu receta." });
    }
});

app.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        service: 'api_gateway'
    });
});

app.get('/api/monitor', async (req, res) => {
    const services = [
        { name: 'api_gateway', health: 'http://localhost:3000/health', metrics: null },
        { name: 'servicio_llm', health: 'http://localhost:3001/health', metrics: 'http://localhost:3001/metrics' },
        { name: 'servicio_bd', health: 'http://localhost:3002/health', metrics: 'http://localhost:3002/metrics' },
        { name: 'servicio_clima', health: 'http://localhost:3003/health', metrics: 'http://localhost:3003/metrics' },
        { name: 'servicio_mapas', health: 'http://localhost:3004/health', metrics: 'http://localhost:3004/metrics' }
    ];

    const results = [];

    for (const svc of services) {
        let health = { status: 'down' };
        let metrics = null;

        try {
            const h = await axios.get(svc.health, { timeout: 3000 });
            health = h.data;
        } catch (_) {}

        if (svc.metrics) {
            try {
                const m = await axios.get(svc.metrics, { timeout: 3000 });
                metrics = m.data;
            } catch (_) {
                metrics = { error: 'metrics unavailable' };
            }
        }

        results.push({
            service: svc.name,
            health,
            metrics
        });
    }

    res.json({
        timestamp: new Date().toISOString(),
        services: results
    });
});

const PORT = 3000;
app.listen(PORT, async () => {
    await conectarRabbitMQ();
    console.log(`\n🚀 API GATEWAY LISTO`);
    console.log(`🌍 Web disponible en: http://localhost:${PORT}`);
    console.log(`-------------------------------------------`);
});