// Simulamos ser un usuario enviando datos desde una web o un móvil
fetch('http://localhost:3000/pedir-receta', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        usuario: "Nuria",
        ingredientes: ["tomate", "huevo", "queso"],
        lat: 40.4168, // Coordenadas de Madrid
        lon: -3.7038
    })
})
.then(respuesta => respuesta.json())
.then(datos => console.log(JSON.stringify(datos, null, 2)))
.catch(console.error);