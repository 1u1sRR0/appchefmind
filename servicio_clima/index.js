const amqp = require('amqplib'); 
const axios = require('axios');  
const express = require('express');
const healthApp = express();
const HEALTH_PORT = 3003;


const API_KEY = '77c3017d5812f0f151e1c76d8afa0e84'; 
const BASE_URL = 'https://api.openweathermap.org/data/2.5';

let metrics = {
    messagesProcessed: 0,
    errors: 0,
    lastLatencyMs: 0
};

async function iniciarServicioClima() {
    try {
        
        const conexion = await amqp.connect('amqp://localhost');
        const canal = await conexion.createChannel();

        
        const colaPeticiones = 'peticiones_clima';
        await canal.assertQueue(colaPeticiones, { durable: false });

        console.log("🌤️ [Servicio Clima] Encendido y esperando peticiones en la cola...");

        
        canal.consume(colaPeticiones, async (mensaje) => {
            if (mensaje !== null) {
                const startedAt = Date.now();
                
                const peticion = JSON.parse(mensaje.content.toString());
                console.log(`\n📥 Petición recibida para coordenadas: ${peticion.lat}, ${peticion.lon}`);

             
                let resultadoClima;
                try {
                    const url = `${BASE_URL}/weather?lat=${peticion.lat}&lon=${peticion.lon}&appid=${API_KEY}&units=metric&lang=es`;
                    const res = await axios.get(url);
                    resultadoClima = {
                        temp: res.data.main.temp,
                        description: res.data.weather[0].description,
                        humidity: res.data.main.humidity,
                        recomendacion: recomendarPlato(res.data.main.temp, res.data.weather[0].description)
                    };
                    console.log(`✅ Clima encontrado: ${resultadoClima.temp}°C, ${resultadoClima.description}`);
                } catch (error) {
                    console.error('❌ Error buscando clima, usando datos de emergencia.');
                    resultadoClima = { temp: 20, description: 'moderado', humidity: 60, recomendacion: 'moderado', fallback: true };
                }
            
                canal.sendToQueue(
                    mensaje.properties.replyTo,
                    Buffer.from(JSON.stringify(resultadoClima)),
                    { correlationId: mensaje.properties.correlationId } 
                );

                metrics.messagesProcessed += 1;
                metrics.lastLatencyMs = Date.now() - startedAt;

                canal.ack(mensaje);
            }
        });

    } catch (error) {
        console.error("No se pudo conectar a RabbitMQ:", error);
    }
}


function recomendarPlato(temp, description) {
    if (temp > 25 || description.includes('claro') || description.includes('sol')) return 'frío y refrescante';
    if (temp < 15 || description.includes('lluv') || description.includes('nub')) return 'caliente y reconfortante';
    return 'moderado';
}


iniciarServicioClima();

healthApp.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        service: 'servicio_clima'
    });
});

healthApp.get('/metrics', (req, res) => {
    res.json({
        service: 'servicio_clima',
        ...metrics
    });
});

healthApp.listen(HEALTH_PORT, () => {
    console.log(`💚 Health servicio_clima en http://localhost:${HEALTH_PORT}/health`);
});