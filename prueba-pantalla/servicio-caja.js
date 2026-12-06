(() => {
  const scopes = ['https://www.googleapis.com/auth/spreadsheets'];
  const operaciones = [
    'obtenerEstadoCaja', 'registrarVenta', 'registrarDeuda',
    'listarDeudasPublico', 'registrarAbonoDeuda', 'cerrarDiaGeneral'
  ];
  const {clientId, deploymentId} = window.configuracionCaja;
  const boton = document.getElementById('conectarCaja');
  const estado = document.getElementById('estadoConexionCaja');
  const configurada = /^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId)
    && /^[\w-]+$/.test(deploymentId);

  let acceso;
  let caducidad = 0;
  let autorizacionPendiente;

  function bloquear(mensaje) {
    estado.textContent = mensaje;
    boton.hidden = false;
    boton.disabled = !configurada;
  }

  function obtenerAcceso() {
    if (acceso && Date.now() < caducidad) return Promise.resolve(acceso);
    if (!configurada) return Promise.reject(new Error('La conexión de Caja todavía no está configurada.'));
    if (!autorizacionPendiente) {
      let resolver;
      const promesa = new Promise(resolve => { resolver = resolve; });
      autorizacionPendiente = {promesa, resolver};
      bloquear('Conecta tu cuenta de Google para continuar.');
    }
    return autorizacionPendiente.promesa;
  }

  boton.addEventListener('click', () => {
    const oauth = window.google?.accounts?.oauth2;
    if (!oauth) {
      bloquear('Google aún no pudo cargar. Revisa la conexión e inténtalo de nuevo.');
      return;
    }

    // Keep waiting operations in memory if the account dialog is closed.
    boton.disabled = true;
    const fallo = () => bloquear('No se pudo autorizar la conexión. Puedes intentarlo de nuevo.');
    try {
      oauth.initTokenClient({
        client_id: clientId,
        scope: scopes.join(' '),
        include_granted_scopes: false,
        error_callback: fallo,
        callback: respuesta => {
          if (respuesta.error || !respuesta.access_token
              || !oauth.hasGrantedAllScopes(respuesta, ...scopes)) {
            fallo();
            return;
          }
          acceso = respuesta.access_token;
          const segundos = Number(respuesta.expires_in) || 3600;
          caducidad = Date.now() + Math.max(0, segundos - 60) * 1000;
          const pendiente = autorizacionPendiente;
          autorizacionPendiente = undefined;
          estado.textContent = '';
          boton.hidden = true;
          pendiente?.resolver(acceso);
        }
      }).requestAccessToken({prompt: ''});
    } catch {
      fallo();
    }
  });

  async function enviar(nombre, argumentos, reautorizado = false) {
    const token = await obtenerAcceso();
    const respuesta = await fetch(
      'https://script.googleapis.com/v1/scripts/' + encodeURIComponent(deploymentId) + ':run',
      {
        method: 'POST',
        headers: {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'},
        body: JSON.stringify({function: 'ejecutarCaja', parameters: [nombre, argumentos]})
      }
    );
    if (respuesta.status === 401 && !reautorizado) {
      if (acceso === token) {
        acceso = undefined;
        caducidad = 0;
      }
      return enviar(nombre, argumentos, true);
    }
    const cuerpo = await respuesta.json();
    if (!respuesta.ok || !cuerpo.done || cuerpo.error) {
      const detalle = cuerpo.error?.details?.find(item => item.errorMessage);
      const mensaje = detalle?.errorMessage || 'Google no pudo completar la operación.';
      if (!respuesta.ok) estado.textContent = mensaje;
      throw new Error(mensaje);
    }
    return cuerpo.response?.result;
  }

  function cliente(exito, fallo) {
    const interfaz = {
      withSuccessHandler: callback => cliente(callback, fallo),
      withFailureHandler: callback => cliente(exito, callback)
    };
    for (const nombre of operaciones) {
      interfaz[nombre] = (...argumentos) => { enviar(nombre, argumentos).then(exito, fallo); };
    }
    return interfaz;
  }

  if (!configurada) bloquear('La conexión de Caja todavía no está configurada.');
  window.google ??= {};
  window.google.script = {run: cliente()};
})();
