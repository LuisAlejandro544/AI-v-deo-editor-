/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Componente principal de la aplicación.
 * Su única lógica es renderizar una vista limpia y centrada
 * con el mensaje "Hello World" dentro de un elemento semántico <main>.
 */
export default function App() {
  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-white text-slate-900">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
        Hello World
      </h1>
    </main>
  );
}
