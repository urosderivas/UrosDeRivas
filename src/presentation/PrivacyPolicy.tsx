import './PolicyPages.css';
import { CLUB, clubAddressLine } from '../config';

export function PrivacyPolicy() {
  return (
    <div className="policy-container">
      <div className="policy-content">
        <h1>Política de privacidad y Protección de datos</h1>
        
        <p>
          <strong>{CLUB.legalName}</strong> con CIF: {CLUB.cif}, conforme al Reglamento General de Protección de Datos (UE) 2016/679, cumple la legislación vigente en materia de protección de datos personales, respeta la privacidad de los usuarios y el secreto y seguridad de los datos personales, adoptando para ello las medidas técnicas y organizativas necesarias para evitar la pérdida, mal uso, alteración, acceso no autorizado y robo de los Datos Personales facilitados, habida cuenta del estado de la tecnología, la naturaleza de los datos y los riesgos a los que están expuestos.
        </p>

        <p>
          Así, los datos de carácter personal sólo se obtendrán para su tratamiento, cuando sean adecuados, pertinentes y no excesivos en relación con el ámbito y las finalidades determinadas, explícitas y legítimas para las que se hayan obtenido, y que serán cancelados cuando hayan dejado de ser necesarios o pertinentes para dicha finalidad, o cuando lo solicite el titular en el ejercicio de sus derechos.
        </p>

        <p>
          Cuando se recaben datos personales a través del sitio web, el usuario será el único responsable a causa de la cumplimentación de los formularios con datos falsos, inexactos, incompletos o no actualizados.
        </p>

        <p>Y en virtud de la normativa vigente, se procede a facilitar la siguiente información:</p>
        
        <p>
          La identidad responsable de los tratamientos de datos es <strong>{CLUB.legalName}</strong>, con domicilio en {clubAddressLine}, con el número de CIF {CLUB.cif} y correo electrónico de contacto <a href={`mailto:${CLUB.contactEmail}`}>{CLUB.contactEmail}</a>. Inscrita en el Registro Mercantil de Madrid, en el tomo…. Expedida el 01/01/2020 con el número 01012020.
        </p>

        <h2>Datos relativos a clientes, socios y proveedores</h2>
        <p>
          El caso de que usted haya facilitado los datos personales, bien en su calidad de cliente, socio o de proveedor, {CLUB.legalName} los utilizará para el mantenimiento de la relación contractual existente.
        </p>
        <p>
          Con tu cuenta de la web guardamos tu email y tu nombre, apellidos y teléfono, que te pedimos en «Mi cuenta» o antes de tu primera compra, inscripción o cita. El club los usa solo para contactarte por ellas. Puedes cambiarlos cuando quieras desde «Mi cuenta» y pedir al club que borre tu cuenta; el club conserva los pedidos e inscripciones ya hechos mientras lo exija la ley.
        </p>

        <h2>Marketing y publicidad</h2>
        <p>
          {CLUB.legalName} podrá enviarle información comercial que considere de su interés relativa a la actividad o los productos que usted haya adquirido, o cualquier otros relacionados.
        </p>
        <p>
          Avisos por email y notificaciones en el móvil: solo si los activas en «Mi cuenta», y por separado los avisos del club
          (horarios, entregas, novedades) y las ofertas de los patrocinadores del club. Para estos envíos usamos tu email, tu nombre
          y, si activas las notificaciones en un dispositivo, la dirección técnica que da tu navegador para recibirlas (no tu número
          de teléfono). Los datos no se ceden a los patrocinadores. Puedes darte de baja cuando quieras en «Mi cuenta» o con el
          enlace que va en cada email.
        </p>

        <h2>Comunicación de datos</h2>
        <p>
          {CLUB.legalName} para la prestación de sus servicios podrá contratar a otras empresas para su ejecución, pudiendo tener éstas acceso a los datos de carácter personal... garantizando siempre los mismos estándares de calidad en materia de cumplimiento de protección de datos.
        </p>

        <h2>Base legitimadora y Plazos</h2>
        <p>
          La base legitimadora será el propio consentimiento dado por el interesado, relaciones contractuales, o el interés legítimo. Los datos se conservarán mientras se mantenga la relación contractual.
        </p>

        <h2>Ejercicio de derechos</h2>
        <p>Cualquier persona podrá ejercer los siguientes derechos:</p>
        <ol>
          <li>Derecho de información.</li>
          <li>Derecho de acceso.</li>
          <li>Derecho de modificación.</li>
          <li>Derecho de supresión.</li>
          <li>Derecho de oposición.</li>
          <li>Derecho a limitar el tratamiento.</li>
          <li>Derecho a la portabilidad.</li>
        </ol>
        <p>
          Para el ejercicio de estos derechos, puede dirigirse a {CLUB.legalName} en la siguiente dirección <a href={`mailto:${CLUB.contactEmail}`}>{CLUB.contactEmail}</a>, previa acreditación de su identidad, o bien presentar una reclamación ante la AEPD (<a href="https://www.aepd.es" target="_blank" rel="noopener noreferrer">www.aepd.es</a>).
        </p>
      </div>
    </div>
  );
}
