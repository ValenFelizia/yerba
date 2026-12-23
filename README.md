# yerba

Mejoras para el frontend de escritorio de T3 Code, mantenidas por [ValenFelizia](https://github.com/ValenFelizia) e [iledesma08](https://github.com/iledesma08).

> **Proyecto no oficial.** No está afiliado, respaldado ni mantenido por T3 Tools, Inc. T3 Code es de T3 Tools, Inc. y su código está en [pingdotgg/t3code](https://github.com/pingdotgg/t3code).

Acá no hay un fork. Cada mejora es una carpeta en `features/` que se aplica sobre la versión oficial que tengas instalada. El resultado se usa con **View → Use Custom Frontend…**, sin tocar la app ni el servidor.

| Feature | Qué hace |
| --- | --- |
| `spaces-bar` | Espacios o proyectos en una sola fila, con una marca cada uno: ● te necesita, ✓ terminó, ○ está trabajando. Se arrastra para desplazarla. Con click derecho se oculta o se mueve de espacio. La lista completa (`⌄`) tiene buscador, orden y lo oculto. |
| `open-in-repo` | Abre el repositorio del proyecto en GitHub, GitLab u otro host desde los detalles del hilo. |
| `compact-status` | Muestra el estado del hilo como icono junto al título. |

## Instalar

Necesitás git, Node 24 o posterior y [Vite+](https://viteplus.dev) (`vp`).

```sh
git clone https://github.com/ValenFelizia/yerba.git
cd yerba
node yerba.mjs build
```

La primera vez baja T3 Code e instala dependencias, y tarda unos minutos. Al terminar muestra una ruta. En T3 Code abrí **View → Use Custom Frontend…**, pegala y elegí **Trust and Use**.

## Actualizar

```sh
node yerba.mjs update
```

Baja los cambios de este repo y vuelve a compilar para tu versión de T3 Code. En Windows también podés hacer doble clic en `yerba.cmd`. La carpeta de salida es siempre la misma, así que la ventana de T3 Code se recarga sola al terminar. Guardá antes lo que no hayas enviado.

## Si algo se rompe

T3 Code oficial tiene prioridad.

- **T3 Code se actualizó.** El frontend compilado para otra versión lo detecta al abrir y vuelve solo al oficial. Corré `update` y elegí la carpeta de nuevo.
- **Una feature choca o no pasa sus pruebas.** Se omite esa y el resto se compila. El motivo aparece al final.
- **Falla la compilación.** No se publica nada y seguís con lo que tenías.
- **Querés volver a mano.** Usá **View → Restore Bundled Frontend**.

## Configurar

Copiá `config.example.json` como `config.local.json`. Ese archivo y la carpeta `local/` no se suben a Git, así que ahí van los nombres de tus proyectos y tus logos.

- `features`: cuáles activar. Sin esta clave se activan todas.
- `spaces`: tus espacios iniciales. `projects` lleva el título o la carpeta exacta de cada proyecto. También podés crearlos desde la app.

Lo que ocultás, el orden y la vista elegida quedan guardados en la app, en esa computadora. Las copias en worktrees arrancan ocultas.

## Cambiar una feature

1. `node yerba.mjs check` deja el código de T3 Code con las features aplicadas en `~/.t3/yerba/source`.
2. Editá ahí.
3. `node yerba.mjs export` guarda los cambios en `features/`.
4. `node yerba.mjs build` prueba y compila.

Para sumar una feature, creá `features/<nombre>/feature.json` con la misma forma que las demás. El código nuevo va en `files/apps/web/src/yerba/<nombre>/`. En `edits` van los archivos de T3 Code que necesitás modificar, con la menor cantidad de líneas posible. Dos features no pueden editar el mismo archivo.

Sólo sirven cambios de `apps/web`. Lo que necesite tocar el servidor queda afuera, porque la app oficial usa el suyo.

## Licencia

MIT. Incluye código derivado de T3 Code, también MIT. Ver [LICENSE](LICENSE).
