require('dotenv').config();
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const Anthropic = require('@anthropic-ai/sdk');

const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
});

if (!fs.existsSync('./imagenes')) {
    fs.mkdirSync('./imagenes');
}

async function analizarImagen(imagePath, grupoNombre) {
    try {
        console.log(`   🔍 Leyendo imagen: ${imagePath}`);
        const imageBuffer = fs.readFileSync(imagePath);
        const base64Image = imageBuffer.toString('base64');
        
        let prompt = "Analiza esta imagen y extrae toda la información relevante.";
        
        if (grupoNombre.includes('CAJA')) {
            prompt = `Esta imagen es de un cierre de caja de un restaurante. 
            Extrae los siguientes datos si están visibles:
            - Ventas totales
            - Efectivo
            - Tarjetas (débito/crédito)
            - Propinas
            - Diferencias o faltantes
            - Fecha y hora del cierre
            - Cualquier otra información financiera relevante
            
            Responde en formato JSON estructurado.`;
        } else if (grupoNombre.includes('PROV')) {
            prompt = `Esta imagen es una factura o pedido de proveedor.
            Extrae los siguientes datos si están visibles:
            - Nombre del proveedor
            - Monto total
            - Productos/items
            - Fecha
            - Número de factura
            
            Responde en formato JSON estructurado.`;
        }
        
        console.log(`   📡 Enviando a Claude API...`);
        const message = await anthropic.messages.create({
            model: "claude-sonnet-4-20250514",
            max_tokens: 1024,
            messages: [{
                role: "user",
                content: [
                    {
                        type: "image",
                        source: {
                            type: "base64",
                            media_type: "image/jpeg",
                            data: base64Image,
                        },
                    },
                    {
                        type: "text",
                        text: prompt
                    }
                ],
            }],
        });
        
        console.log(`   ✅ Respuesta recibida de Claude`);
        return message.content[0].text;
    } catch (error) {
        console.error('   ❌ Error analizando imagen:', error.message);
        return null;
    }
}

const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        headless: true,
        args: ['--no-sandbox']
    }
});

client.on('qr', (qr) => {
    console.log('\n🔗 Escaneá este QR con tu WhatsApp:\n');
    qrcode.generate(qr, {small: true});
});

client.on('ready', async () => {
    console.log('✅ Bot conectado y listo!');
    console.log('📱 Escuchando grupos AGAVE...\n');
});

client.on('message', async (message) => {
    try {
        const chat = await message.getChat();
        
        if (chat.isGroup && chat.name && chat.name.includes('AGAVE')) {
            console.log(`\n🔔 [${chat.name}]`);
            console.log(`   Tipo: ${message.type}`);
            console.log(`   Tiene media: ${message.hasMedia}`);
            
            const data = {
                timestamp: new Date().toISOString(),
                grupo: chat.name,
                from: message.from,
                mensaje: message.body,
                tipo: message.type,
                tieneArchivo: message.hasMedia
            };
            
            // Intentar descargar CUALQUIER tipo de media
            if (message.hasMedia) {
                console.log(`   📎 Detectado archivo adjunto - descargando...`);
                
                try {
                    const media = await message.downloadMedia();
                    console.log(`   📄 Media descargado - mimetype: ${media.mimetype}`);
                    
                    // Solo procesar si es imagen
                    if (media.mimetype && media.mimetype.startsWith('image/')) {
                        const timestamp = Date.now();
                        const ext = media.mimetype.split('/')[1] || 'jpg';
                        const filename = `./imagenes/${chat.name.replace(/[^a-z0-9]/gi, '_')}_${timestamp}.${ext}`;
                        
                        fs.writeFileSync(filename, media.data, 'base64');
                        console.log(`   💾 Imagen guardada: ${filename}`);
                        
                        console.log(`   🤖 Iniciando análisis con IA...`);
                        const analisis = await analizarImagen(filename, chat.name);
                        
                        if (analisis) {
                            console.log(`\n   📊 ANÁLISIS COMPLETADO:`);
                            console.log(`   ${analisis}\n`);
                            data.analisisIA = analisis;
                            data.imagenGuardada = filename;
                        }
                    } else {
                        console.log(`   ⏭️  No es imagen (${media.mimetype}) - ignorando análisis`);
                    }
                } catch (downloadError) {
                    console.error(`   ❌ Error descargando:`, downloadError.message);
                }
            }
            
            const jsonFilename = 'mensajes_agave_' + new Date().toISOString().split('T')[0] + '.json';
            let mensajes = [];
            
            if (fs.existsSync(jsonFilename)) {
                mensajes = JSON.parse(fs.readFileSync(jsonFilename, 'utf8'));
            }
            
            mensajes.push(data);
            fs.writeFileSync(jsonFilename, JSON.stringify(mensajes, null, 2));
            console.log(`   ✅ Guardado`);
        }
    } catch (error) {
        console.error('❌ ERROR:', error.message);
    }
});

console.log('🚀 Iniciando bot...\n');
client.initialize();
