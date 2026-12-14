import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import './InformationPage.css'

/** Canal público para reportar problemas (el repositorio del frontend es público). */
export const SUPPORT_URL = 'https://github.com/miniproyecto-2PI/FrontEnd/issues'

interface InfoSection {
  title: string
  body: ReactNode
}

interface InfoTopic {
  title: string
  path: string
  intro: ReactNode
  sections: InfoSection[]
}

const modKey = 'Ctrl (⌘ en Mac)'

const topics: Record<'ayuda' | 'accesibilidad' | 'privacidad' | 'terminos', InfoTopic> = {
  ayuda: {
    title: 'Ayuda',
    path: '/ayuda',
    intro: 'Respuestas cortas a las dudas más comunes, ordenadas según lo que quieres hacer.',
    sections: [
      {
        title: 'Crear una cuenta e iniciar sesión',
        body: <>
          <p>Regístrate con tu correo o con Google. Con Google solo te pediremos elegir un nombre de usuario.</p>
          <p>
            Si olvidaste tu contraseña, ve a <Link to="/ingresar">Iniciar sesión</Link> y elige «¿Olvidaste tu contraseña?».
            Te enviaremos un enlace para crear una nueva.
          </p>
        </>,
      },
      {
        title: 'Crear una sala e invitar a tu grupo',
        body: <ol>
          <li>En tu <Link to="/panel">panel</Link>, elige «Nueva sala» y escribe un nombre, por ejemplo «Repaso del parcial».</li>
          <li>La sala recibe un ID de 8 caracteres, por ejemplo 8K4M9Q2T.</li>
          <li>Comparte el ID o el enlace de la sala. El ID se escribe en el panel; el enlace abre la sala directamente.</li>
        </ol>,
      },
      {
        title: 'Unirte a una sala',
        body: <>
          <p>
            Escribe el ID en tu panel, en el campo «ID de la sala para unirte», y elige «Unirme». También puedes abrir el
            enlace que te compartieron.
          </p>
          <p>Las salas a las que entras quedan en tu panel, en «Salas a las que te uniste», para volver sin escribir el ID.</p>
        </>,
      },
      {
        title: 'Permisos de cámara y micrófono',
        body: <>
          <p>
            Al entrar a una sala, el navegador te pregunta si Estudiemos puede usar tu cámara y tu micrófono. Si no los
            permites, puedes seguir usando el chat.
          </p>
          <p>
            Si los bloqueaste por error, abre la configuración del sitio (el ícono junto a la dirección de la página), permite
            la cámara y el micrófono y vuelve a cargar la página.
          </p>
        </>,
      },
      {
        title: 'Compartir tu pantalla',
        body: <>
          <p>
            En la sala, elige «Compartir pantalla» y escoge una pestaña, una ventana o toda la pantalla. Mientras presentas,
            el botón dice «Presentando»: desde ahí puedes cambiar lo que presentas (reemplaza lo que estabas mostrando) o
            dejar de presentar.
          </p>
          <p>
            Los navegadores de celular normalmente no permiten compartir pantalla. Para presentar, usa un computador; en el
            celular sí puedes ver lo que presentan los demás.
          </p>
        </>,
      },
      {
        title: 'Chat e historial',
        body: <p>
          Los mensajes de la sala se guardan: al entrar ves los más recientes y puedes cargar los anteriores. Pulsa Enter para
          enviar y Mayús + Enter para una nueva línea. Si envías muchos mensajes muy seguidos, el chat te pedirá esperar unos
          segundos.
        </p>,
      },
      {
        title: 'Atajos de teclado en la sala',
        body: <ul>
          <li>{modKey} + D: activar o desactivar el micrófono.</li>
          <li>{modKey} + E: activar o desactivar la cámara.</li>
          <li>Alt + C: abrir o cerrar el chat.</li>
          <li>Esc: cerrar menús y salir de pantalla completa.</li>
        </ul>,
      },
      {
        title: 'Algo no funciona',
        body: <>
          <p>
            La primera vez del día, el servidor puede tardar hasta un minuto en responder mientras se activa. Espera y usa
            «Reintentar». Si se corta la conexión en una sala, Estudiemos intenta reconectarte solo.
          </p>
          <p>
            Si el problema sigue, cuéntanos qué pasó en <a href={SUPPORT_URL} target="_blank" rel="noreferrer">el
            registro de reportes del proyecto (se abre en una pestaña nueva)</a>.
          </p>
        </>,
      },
    ],
  },
  accesibilidad: {
    title: 'Accesibilidad',
    path: '/accesibilidad',
    intro: 'Puedes recorrer Estudiemos con el teclado, orientarte con un lector de pantalla y ajustar el tamaño del texto.',
    sections: [
      { title: 'Navegar con el teclado', body: <p>Pulsa Tab para avanzar al siguiente enlace o control y Mayús + Tab para volver al anterior. El contorno indica dónde estás. Para abrir un enlace, pulsa Intro.</p> },
      { title: 'Ir al contenido principal', body: <p>Al empezar a recorrer la página con Tab, encontrarás el enlace «Saltar al contenido». Actívalo para pasar directamente al contenido principal. Con un lector de pantalla también puedes usar la lista de encabezados para encontrar una sección.</p> },
      { title: 'Ampliar la lectura', body: <p>Usa el zoom del navegador para leer con mayor comodidad. En Windows, pulsa Ctrl y + para ampliar, Ctrl y − para reducir y Ctrl y 0 para recuperar el tamaño original.</p> },
    ],
  },
  privacidad: {
    title: 'Privacidad',
    path: '/privacidad',
    intro: 'Qué datos usa Estudiemos, para qué y cómo puedes controlarlos, según la Ley 1581 de 2012 de protección de datos personales.',
    sections: [
      {
        title: 'Datos que guardamos',
        body: <ul>
          <li>Tu cuenta: nombres, apellidos, nombre de usuario, correo y foto o avatar.</li>
          <li>Las salas que creas: nombre, ID y fecha de creación.</li>
          <li>Los mensajes del chat de cada sala, con su autor y su hora, para mostrar el historial.</li>
        </ul>,
      },
      {
        title: 'Lo que no guardamos',
        body: <p>
          El audio, el video y la pantalla compartida viajan cifrados entre los participantes de la sala y no se graban ni se
          guardan en nuestros servidores. Tampoco guardamos tu contraseña: la administra el servicio de autenticación.
        </p>,
      },
      {
        title: 'Para qué los usamos',
        body: <p>
          Solo para que puedas iniciar sesión, mostrar tu nombre y tu foto a las personas de tus salas y conservar el chat. No
          vendemos ni compartimos tus datos con fines comerciales.
        </p>,
      },
      {
        title: 'Dónde se guardan',
        body: <p>
          La cuenta y los mensajes se guardan en Firebase (Google Cloud) y la foto de perfil en Cloudinary. En tu navegador
          guardamos la sesión de la pestaña abierta y la lista de salas a las que te uniste en ese equipo.
        </p>,
      },
      {
        title: 'Tus derechos',
        body: <>
          <p>
            Puedes conocer, actualizar y corregir tus datos en <Link to="/perfil">tu perfil</Link>. También puedes eliminar tu
            cuenta desde el perfil: borramos tu perfil, tu foto y las salas que creaste con su chat. Los mensajes que enviaste
            en salas de otras personas se conservan en el historial de esas salas.
          </p>
          <p>
            Para cualquier solicitud sobre tus datos, escríbenos en <a href={SUPPORT_URL} target="_blank" rel="noreferrer">el
            registro de reportes del proyecto (se abre en una pestaña nueva)</a>.
          </p>
        </>,
      },
    ],
  },
  terminos: {
    title: 'Términos de servicio',
    path: '/terminos-de-servicio',
    intro: 'Estas condiciones orientan el uso de tu cuenta y la convivencia en las salas de estudio de Estudiemos.',
    sections: [
      { title: 'Tu cuenta', body: <p>Usa tu propia cuenta para participar. Mantén tus credenciales en privado y cierra la sesión cuando termines de estudiar en un equipo compartido.</p> },
      { title: 'Acceso a las salas', body: <p>Entra a las salas a las que te hayan invitado. Antes de compartir un código de acceso con otra persona, pide permiso a quien organizó la sala.</p> },
      { title: 'Convivencia y materiales', body: <p>Respeta las intervenciones de tus compañeros y evita el acoso, la suplantación de identidad y el envío de mensajes repetitivos. Comparte materiales propios o que tengas permiso para distribuir. Pide autorización antes de grabar una sesión o difundir conversaciones fuera del grupo.</p> },
    ],
  },
}

export type InformationTopic = keyof typeof topics

export function InformationPage({ topic }: { topic: InformationTopic }) {
  const { title, intro, sections } = topics[topic]
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [topic])

  return (
    <main id="main-content" className="page-shell info-page" tabIndex={-1}>
      <div className="page-card">
        <nav className="info-nav" aria-label="Información de la plataforma">
          {Object.values(topics).map(({ path, title }) => (
            <NavLink key={path} to={path}>{title}</NavLink>
          ))}
        </nav>
        <h1 ref={heading} tabIndex={-1}>{title}</h1>
        <p>{intro}</p>
        <div className="info-sections">
          {sections.map(({ title: subtitle, body }) => (
            <section key={subtitle}>
              <h2>{subtitle}</h2>
              {body}
            </section>
          ))}
        </div>
      </div>
    </main>
  )
}
