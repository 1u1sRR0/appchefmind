const amqp = require('amqplib');
const axios = require('axios');
const express = require('express');
const healthApp = express();
const HEALTH_PORT = 3004;

const BASE_URL = 'https://nominatim.openstreetmap.org';

let metrics = {
    messagesProcessed: 0,
    errors: 0,
    lastLatencyMs: 0
};

async function iniciarServicioMapas() {
    try {
        // 1. Conectarnos al tablón de anuncios
        const conexion = await amqp.connect('amqp://localhost');
        const canal = await conexion.createChannel();

        // 2. Crear una bandeja de entrada solo para mapas
        const colaPeticiones = 'peticiones_mapas';
        await canal.assertQueue(colaPeticiones, { durable: false });

        console.log("🗺️ [Servicio Mapas] Encendido y esperando peticiones de búsqueda...");

        // 3. Escuchar peticiones
        canal.consume(colaPeticiones, async (mensaje) => {
            const startedAt = Date.now();
            if (mensaje !== null) {
                const peticion = JSON.parse(mensaje.content.toString());
                console.log(`\n📥 Buscando supermercados cerca de: ${peticion.lat}, ${peticion.lon}`);

                // Llamamos a la función reciclando la lógica de tu compañero
                const resultadoTiendas = await buscarTiendasCercanas(peticion.lat, peticion.lon);

                // 4. Devolver la respuesta a quien preguntó
                canal.sendToQueue(
                    mensaje.properties.replyTo,
                    Buffer.from(JSON.stringify(resultadoTiendas)),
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

// --- LÓGICA RECICLADA DE TU COMPAÑERO ---
function calcularDistancia(lat1, lon1, lat2, lon2) {
    const R = 6371; 
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
}

async function buscarTiendasCercanas(lat, lon) {
    try {
        let tiendas = [];
        const radiosBusqueda = [1, 5, 10]; // Simplificado a 1, 5 y 10 km
        
        for (const radioKm of radiosBusqueda) {
            if (tiendas.length >= 3) break; 
            
            const latOffset = radioKm / 111.32;
            const lonOffset = radioKm / (111.32 * Math.cos(lat * Math.PI / 180));
            const minLat = lat - latOffset;
            const maxLat = lat + latOffset;
            const minLon = lon - lonOffset;
            const maxLon = lon + lonOffset;
            
            const urlBusqueda = `${BASE_URL}/search?amenity=supermarket&bounded=1&viewbox=${minLon},${minLat},${maxLon},${maxLat}&format=json&limit=3`;
            
            const respuesta = await axios.get(urlBusqueda, {
                headers: { 'User-Agent': 'ChefCreativoMicroservicios/1.0' }
            });
            
            if (respuesta.data && respuesta.data.length > 0) {
                const nuevasTiendas = respuesta.data.map(t => ({
                    nombre: t.name || 'Supermercado',
                    direccion: t.display_name,
                    distancia: calcularDistancia(lat, lon, parseFloat(t.lat), parseFloat(t.lon))
                })).filter(t => t.distancia <= radioKm);
                
                tiendas = [...tiendas, ...nuevasTiendas];
            }
        }
        
        // Ordenar por cercanía
        tiendas.sort((a, b) => a.distancia - b.distancia);
        return { tiendas: tiendas.slice(0, 3), fallback: false };

    } catch (error) {
        console.error('❌ Error buscando tiendas:', error.message);
        return { tiendas: [], fallback: true };
    }
}
// ----------------------------------------

// Arrancar el trabajador
iniciarServicioMapas();

healthApp.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        service: 'servicio_mapas'
    });
});

healthApp.get('/metrics', (req, res) => {
    res.json({
        service: 'servicio_mapas',
        ...metrics
    });
});

healthApp.listen(HEALTH_PORT, () => {
    console.log(`💚 Health servicio_mapas en http://localhost:${HEALTH_PORT}/health`);
});