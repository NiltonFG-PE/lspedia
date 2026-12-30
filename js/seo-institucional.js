/* LSPedia — identidad institucional y SEO semántico adicional. */
(function(){
  'use strict';

  const DESCRIPCION='LSPedia es un diccionario visual gratuito de español que ayuda a comprender palabras y conceptos con apoyo de imágenes y videos en Lengua de Señas Peruana (LSP).';

  // El H1 visible pertenece al router de Vocabulario/Diccionario y a la traducción.
  // La capa SEO institucional no modifica el contenido de la vista activa.

  function agregarWebApplication(){
    if(document.getElementById('lspediaJsonLdWebApp'))return;
    const script=document.createElement('script');
    script.id='lspediaJsonLdWebApp';
    script.type='application/ld+json';
    script.textContent=JSON.stringify({
      '@context':'https://schema.org',
      '@type':'WebApplication',
      name:'LSPedia',
      url:'https://lspedia.site/',
      description:DESCRIPCION,
      applicationCategory:'EducationalApplication',
      operatingSystem:'Any',
      isAccessibleForFree:true,
      inLanguage:'es-PE',
      browserRequirements:'Requires a modern web browser',
      author:{
        '@type':'Person',
        name:'Nilton F. G.'
      }
    });
    document.head.appendChild(script);
  }

  function reforzarMeta(){
    let creator=document.querySelector('meta[name="creator"]');
    if(!creator){
      creator=document.createElement('meta');
      creator.name='creator';
      document.head.appendChild(creator);
    }
    creator.content='Nilton F. G.';
  }

  function iniciar(){
    agregarWebApplication();
    reforzarMeta();
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',iniciar,{once:true});
  else iniciar();
})();
