export const HOME_COPY = {
  fr: {
    title: 'Atlas | Suivi de colis international',
    description: 'Suivez vos envois, consultez les dernières étapes et comparez des parcours de démonstration par avion, bateau, train et route.',
  },
  en: {
    title: 'Atlas | International parcel tracking',
    description: 'Look up tracking events and compare sample air, sea, rail, and road journeys with Atlas.',
  },
}

export const GUIDE_COPY = {
  fr: {
    eyebrow: 'GUIDE PRATIQUE',
    title: 'Comment suivre un colis et comprendre son statut',
    lead: 'Retrouvez votre numéro de suivi, comprenez les étapes de livraison et découvrez les particularités des acheminements par avion, bateau ou train.',
    numberTitle: 'Où trouver le numéro de suivi ?',
    numberText: 'Le numéro figure généralement dans l’e-mail de confirmation d’expédition, le reçu du vendeur ou l’avis envoyé par le transporteur. Copiez le numéro complet, sans ajouter le numéro de commande.',
    stepsTitle: 'Comment consulter un suivi ?',
    steps: [
      'Ouvrez la page de suivi Atlas et saisissez le numéro reçu du vendeur ou du transporteur.',
      'Consultez la chronologie pour repérer le dernier événement daté et son lieu.',
      'Revenez plus tard si le colis vient d’être expédié : un nouvel événement apparaît après sa prise en charge et son scan par le transporteur.',
    ],
    statusTitle: 'Que signifient les statuts courants ?',
    statuses: [
      ['Pris en charge', 'Le transporteur a enregistré le colis dans son réseau.'],
      ['En transit', 'Le colis poursuit son acheminement entre des centres ou des pays.'],
      ['En livraison', 'Une étape de livraison au destinataire est en cours.'],
      ['Livré', 'Le transporteur a signalé la livraison. Consultez ses détails si vous ne trouvez pas le colis.'],
      ['Incident ou retour', 'Une vérification peut être nécessaire. Contactez le transporteur ou le vendeur avec votre référence.'],
    ],
    modesTitle: 'Avion, bateau ou train : pourquoi les étapes diffèrent',
    modesText: 'Un envoi aérien peut être scanné lors des correspondances, un conteneur maritime peut rester plusieurs jours sans scan en mer et le fret ferroviaire passe par des terminaux successifs. Une absence de mise à jour ne signifie donc pas à elle seule que le colis est immobilisé. Les parcours multimodaux affichés sur Atlas sont des exemples de démonstration, pas des positions transmises par des transporteurs.',
    limitsTitle: 'Pourquoi le suivi peut-il rester inchangé ?',
    limitsText: 'Les mises à jour dépendent des scans transmis par le transporteur et peuvent être espacées pendant le transport. Atlas n’invente pas d’événements : seul un connecteur transporteur réellement activé peut fournir un historique réel. Les logos affichés dans le catalogue ne signifient pas que chaque transporteur est connecté.',
    action: 'Voir les parcours de démonstration',
    faqTitle: 'Questions fréquentes',
    citationTitle: 'Vous éditez un guide pratique ?',
    citationText: 'Vous pouvez citer cette ressource sur votre site avec ce lien. La publication d’un lien externe dépend de votre choix éditorial.',
    citationLinkLabel: 'Guide de suivi de colis par Atlas',
  },
  en: {
    eyebrow: 'PRACTICAL GUIDE',
    title: 'How to track a parcel and understand its status',
    lead: 'Find your tracking number, understand delivery events, and learn how air, sea, and rail shipments differ.',
    numberTitle: 'Where can I find my tracking number?',
    numberText: 'The number is usually in the shipping confirmation email, the seller’s receipt, or a notice from the carrier. Copy the full tracking number, not your order number.',
    stepsTitle: 'How do I check a tracking update?',
    steps: [
      'Open Atlas tracking and enter the number provided by the seller or carrier.',
      'Read the timeline to find the latest dated event and its location.',
      'Check again later if the parcel was just shipped: a new event appears after the carrier accepts and scans it.',
    ],
    statusTitle: 'What do common tracking statuses mean?',
    statuses: [
      ['Accepted', 'The carrier has registered the parcel in its network.'],
      ['In transit', 'The parcel is moving between facilities or countries.'],
      ['Out for delivery', 'A delivery step to the recipient is underway.'],
      ['Delivered', 'The carrier has reported delivery. Check its delivery details if you cannot find the parcel.'],
      ['Exception or return', 'A check may be needed. Contact the carrier or seller with your reference.'],
    ],
    modesTitle: 'Air, sea, or rail: why tracking events differ',
    modesText: 'Air shipments may be scanned during transfers, ocean containers can go several days without a scan at sea, and rail freight passes through successive terminals. A quiet tracking timeline alone does not mean a parcel is stuck. The multimodal journeys shown on Atlas are sample demonstrations, not positions supplied by carriers.',
    limitsTitle: 'Why has tracking stopped updating?',
    limitsText: 'Updates depend on scans provided by the carrier and may be spaced out during transit. Atlas does not invent events: a real tracking history is available only through an enabled carrier integration. A logo in the carrier catalogue does not mean that carrier is connected.',
    action: 'View sample journeys',
    faqTitle: 'Frequently asked questions',
    citationTitle: 'Publishing a practical resource?',
    citationText: 'You may cite this guide on your site using the link below. Publishing an external link remains an editorial decision for your site.',
    citationLinkLabel: 'Parcel tracking guide by Atlas',
  },
}

export const GUIDE_FAQS = {
  fr: [
    {
      question: 'Où trouver mon numéro de suivi ?',
      answer: GUIDE_COPY.fr.numberText,
    },
    {
      question: 'Pourquoi mon colis ne montre-t-il pas de nouvelle étape ?',
      answer: GUIDE_COPY.fr.limitsText,
    },
    {
      question: 'Atlas suit-il tous les transporteurs affichés ?',
      answer: 'Non. Un logo indique une marque présentée dans le catalogue, pas une connexion technique. Les événements réels nécessitent un connecteur transporteur activé.',
    },
    {
      question: 'Atlas suit-il réellement les bateaux et les trains ?',
      answer: 'Les parcours maritimes et ferroviaires de démonstration illustrent l’interface. Ils ne constituent pas une connexion de suivi en temps réel à un opérateur.',
    },
  ],
  en: [
    {
      question: 'Where can I find my tracking number?',
      answer: GUIDE_COPY.en.numberText,
    },
    {
      question: 'Why is there no new tracking event?',
      answer: GUIDE_COPY.en.limitsText,
    },
    {
      question: 'Does Atlas track every carrier shown?',
      answer: 'No. A logo identifies a brand in the catalogue, not a technical integration. Real tracking events require an enabled carrier connector.',
    },
    {
      question: 'Does Atlas provide live ship or train tracking?',
      answer: 'The sea and rail journeys are interface demonstrations. They are not live tracking integrations with shipping or rail operators.',
    },
  ],
}
