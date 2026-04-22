const amqp = require('amqplib');
const mongoose = require('mongoose');
const express = require('express');
const healthApp = express();
const HEALTH_PORT = 3002;

const UsuarioSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true }
});

const HistorialSchema = new mongoose.Schema({
    usuario: String,
    ingredientes: [String],
    receta_sugerida: String,
    clima: String,
    fecha: { type: Date, default: Date.now }
});

const Usuario = mongoose.model('Usuario', UsuarioSchema);
const Historial = mongoose.model('Historial', HistorialSchema);

const URL_MONGO = 'mongodb://localhost:27017/chef_creativo_microservicios';

async function iniciarServicioBD() {
    try {
        await mongoose.connect(URL_MONGO);
        console.log("🗄️  [Servicio BD] Conectado a MongoDB.");

        const conexion = await amqp.connect('amqp://localhost');
        const canal = await conexion.createChannel();

        const colaHistorial = 'guardar_historial';
        const colaUsuarios = 'gestion_usuarios';
        const colaHistorialConsulta = 'gestion_historial';

        await canal.assertQueue(colaHistorial, { durable: false });
        await canal.assertQueue(colaUsuarios, { durable: false });
        await canal.assertQueue(colaHistorialConsulta, { durable: false });

        console.log("🗄️  [Servicio BD] Esperando órdenes de usuarios e historial...");

        // Guardar historial
        canal.consume(colaHistorial, async (msg) => {
            if (!msg) return;

            try {
                const datos = JSON.parse(msg.content.toString());
                await new Historial(datos).save();
                console.log(`✅ Historial guardado para: ${datos.usuario}`);
            } catch (err) {
                console.error("❌ Error guardando historial:", err.message);
            }

            canal.ack(msg);
        });

        // Registro / Login
        canal.consume(colaUsuarios, async (msg) => {
            if (!msg) return;

            const { accion, datos } = JSON.parse(msg.content.toString());
            let respuesta = { success: false };

            try {
                if (accion === 'registrar') {
                    const existe = await Usuario.findOne({ username: datos.username });

                    if (existe) {
                        respuesta = { success: false, message: "Ese usuario ya existe" };
                    } else {
                        const nuevoUsuario = new Usuario({
                            username: datos.username,
                            password: datos.password
                        });
                        await nuevoUsuario.save();
                        respuesta = { success: true, message: "Usuario registrado con éxito" };
                        console.log(`👤 Nuevo usuario registrado: ${datos.username}`);
                    }
                } else if (accion === 'login') {
                    const user = await Usuario.findOne({
                        username: datos.username,
                        password: datos.password
                    });

                    if (user) {
                        respuesta = { success: true, user: { username: user.username } };
                        console.log(`🔑 Login correcto: ${datos.username}`);
                    } else {
                        respuesta = { success: false, message: "Credenciales incorrectas" };
                    }
                }
            } catch (err) {
                respuesta = { success: false, message: "Error en la base de datos: " + err.message };
            }

            if (msg.properties.replyTo) {
                canal.sendToQueue(
                    msg.properties.replyTo,
                    Buffer.from(JSON.stringify(respuesta)),
                    { correlationId: msg.properties.correlationId }
                );
            }

            canal.ack(msg);
        });

        // Obtener historial
        canal.consume(colaHistorialConsulta, async (msg) => {
            if (!msg) return;

            let respuesta = { history: [] };

            try {
                const items = await Historial.find().sort({ fecha: -1 }).limit(20);

                respuesta = {
                    history: items.map(item => ({
                        createdAt: item.fecha,
                        detectedIngredients: item.ingredientes || [],
                        generatedRecipe: item.receta_sugerida || 'Receta de ChefMind',
                        weatherContext: item.clima || 'moderado'
                    }))
                };

                console.log(`📚 Historial enviado: ${respuesta.history.length} items`);
            } catch (err) {
                console.error("❌ Error obteniendo historial:", err.message);
                respuesta = { history: [], error: err.message };
            }

            if (msg.properties.replyTo) {
                canal.sendToQueue(
                    msg.properties.replyTo,
                    Buffer.from(JSON.stringify(respuesta)),
                    { correlationId: msg.properties.correlationId }
                );
            }

            canal.ack(msg);
        });

    } catch (error) {
        console.error("❌ Error en Servicio BD:", error);
    }
}

iniciarServicioBD();

healthApp.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        service: 'servicio_bd'
    });
});

healthApp.listen(HEALTH_PORT, () => {
    console.log(`💚 Health servicio_bd en http://localhost:${HEALTH_PORT}/health`);
});