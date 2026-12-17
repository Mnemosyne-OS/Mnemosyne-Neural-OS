/**
 * manualDoors.generated.ts — GENERATED FILE, DO NOT EDIT.
 *
 * Source: docs/manual/<locale>/*.doors.json (doc 182)
 * Regenerate: `pnpm manual`
 * Enforced by: manualDoorsDrift.test.ts
 *
 * 3 locale(s), 3 path(s).
 */
import type { DoorsTree } from '../types/manual/manualDoors';

/** locale → the guided paths that ship for it. */
export const MANUAL_DOORS: Record<string, DoorsTree[]> = {
  "en": [
    {
      "guide": "create-apps",
      "page": "create-your-own-apps",
      "locale": "en",
      "title": "Creating your own apps",
      "or": "or",
      "start": "choose",
      "learns": [
        "door.refused",
        "option.preferred",
        "question.skipped"
      ],
      "names": {
        "@mnemosyne-plugins/artisan-studio": "Vitrine Studio",
        "@mnemosyne-plugins/lab-3d": "Lab 3D",
        "@mnemosyne-plugins/muse": "Muse"
      },
      "nodes": {
        "offer": {
          "ask": "You know, creating your own apps is easy. Do you want me to explain how?",
          "yes": {
            "go": "choose"
          },
          "no": {
            "say": "All right, I won't suggest it again. You can always ask me how to create an app."
          },
          "skip": {
            "go": "choose"
          }
        },
        "choose": {
          "ask": "What do you have in mind, {options}?",
          "say": "It's simple: you tell me what you want to make, and I take you to the app that does it.",
          "options": [
            {
              "id": "site",
              "label": "a website",
              "match": [
                "site",
                "sites",
                "website",
                "websites",
                "web",
                "shop",
                "store",
                "page",
                "pages",
                "internet"
              ],
              "then": {
                "go": "site"
              }
            },
            {
              "id": "3d",
              "label": "a 3D object",
              "match": [
                "3d",
                "object",
                "objects",
                "scan",
                "model",
                "dimensional"
              ],
              "then": {
                "go": "lab3d"
              }
            },
            {
              "id": "app",
              "label": "an app of your own",
              "match": [
                "app",
                "apps",
                "application",
                "applications",
                "tool",
                "software",
                "program"
              ],
              "then": {
                "go": "muse"
              }
            },
            {
              "id": "ide",
              "label": "your coding agent, if you code",
              "match": [
                "ide",
                "ides",
                "editor",
                "code",
                "coding",
                "coder",
                "cursor",
                "antigravity",
                "claude",
                "vscode",
                "developer",
                "develop",
                "dev",
                "agent",
                "programmer"
              ],
              "then": {
                "go": "ide"
              }
            }
          ],
          "skip": {
            "say": "All right. Ask me again whenever you like."
          }
        },
        "site": {
          "ask": "Shall I open it?",
          "say": "Vitrine Studio makes a website from photos of your creations. You add your pieces, it composes the scenes and the pages.",
          "yes": {
            "open": "@mnemosyne-plugins/artisan-studio",
            "action": "showTab",
            "say": "Opening Vitrine Studio on your creations.",
            "args": {
              "tab": "pieces"
            }
          },
          "no": {
            "say": "All right. Say \"open Vitrine Studio\" whenever you like."
          },
          "skip": {
            "open": "@mnemosyne-plugins/artisan-studio",
            "say": "Opening Vitrine Studio."
          }
        },
        "lab3d": {
          "ask": "Shall I open it?",
          "say": "Lab 3D makes a 3D object from a video or from photos taken all around the object.",
          "yes": {
            "open": "@mnemosyne-plugins/lab-3d",
            "say": "Opening Lab 3D."
          },
          "no": {
            "say": "All right. Say \"open Lab 3D\" whenever you like."
          },
          "skip": {
            "open": "@mnemosyne-plugins/lab-3d",
            "say": "Opening Lab 3D."
          }
        },
        "muse": {
          "ask": "Shall I open it?",
          "say": "Muse asks you about your idea, one question at a time. Then it prepares a real project on your disk and hands it to the agent of your code editor.",
          "yes": {
            "open": "@mnemosyne-plugins/muse",
            "say": "Opening Muse."
          },
          "no": {
            "say": "All right. Say \"open Muse\" whenever you like."
          },
          "skip": {
            "open": "@mnemosyne-plugins/muse",
            "say": "Opening Muse."
          }
        },
        "openedSite": {
          "ask": "Do you want me to walk you through it?",
          "yes": {
            "open": "@mnemosyne-plugins/artisan-studio",
            "action": "showTab",
            "say": "Everything starts with your creations: add the photos of a piece, and Vitrine Studio composes its scenes.",
            "args": {
              "tab": "pieces"
            }
          },
          "no": {
            "say": "All right, I'll let you work."
          }
        },
        "opened3d": {
          "ask": "Do you want me to walk you through it?",
          "yes": {
            "say": "To start, film an object while walking all around it, then give the video to Lab 3D."
          },
          "no": {
            "say": "All right, I'll let you work."
          }
        },
        "openedMuse": {
          "ask": "Do you want me to walk you through it?",
          "yes": {
            "say": "Describe your idea to Muse in plain words. It asks you one question at a time."
          },
          "no": {
            "say": "All right, I'll let you work."
          }
        },
        "ide": {
          "ask": "Shall I open the page that connects it?",
          "say": "Your coding agent, Cursor, Antigravity or Claude Code, can build the app with your memory: it only needs to be plugged into Mnemosyne.",
          "yes": {
            "say": "Opening Settings, Agents page. Click Connect next to your agent, restart it, then tell it: set up Mnemosyne OS for me.",
            "settings": {
              "page": "agents",
              "tab": "connect"
            }
          },
          "no": {
            "say": "All right. You'll find it in Settings, Agents page."
          },
          "skip": {
            "say": "Opening Settings, Agents page.",
            "settings": {
              "page": "agents",
              "tab": "connect"
            }
          }
        }
      },
      "refusedNote": "I'm leaving out {app}: you told me it didn't interest you.",
      "offer": {
        "after": [
          "create-your-own-apps",
          "site.cartridges.muse",
          "site.cartridges.mnemohub",
          "site.cartridges.bmad"
        ],
        "node": "offer"
      },
      "onOpen": [
        {
          "app": "@mnemosyne-plugins/artisan-studio",
          "node": "openedSite"
        },
        {
          "app": "@mnemosyne-plugins/lab-3d",
          "node": "opened3d"
        },
        {
          "app": "@mnemosyne-plugins/muse",
          "node": "openedMuse"
        }
      ]
    }
  ],
  "es": [
    {
      "guide": "create-apps",
      "page": "crea-tus-propias-apps",
      "locale": "es",
      "title": "Crear tus propias apps",
      "or": "o",
      "start": "choose",
      "learns": [
        "door.refused",
        "option.preferred",
        "question.skipped"
      ],
      "names": {
        "@mnemosyne-plugins/artisan-studio": "Vitrine Studio",
        "@mnemosyne-plugins/lab-3d": "Lab 3D",
        "@mnemosyne-plugins/muse": "Muse"
      },
      "nodes": {
        "offer": {
          "ask": "¿Sabes? Crear tus propias apps es fácil. ¿Quieres que te lo explique?",
          "yes": {
            "go": "choose"
          },
          "no": {
            "say": "De acuerdo, no te lo volveré a proponer. Siempre puedes preguntarme cómo crear una app."
          },
          "skip": {
            "go": "choose"
          }
        },
        "choose": {
          "ask": "¿En qué piensas, {options}?",
          "say": "Es sencillo: me dices lo que quieres hacer y te llevo a la app que lo hace.",
          "options": [
            {
              "id": "site",
              "label": "un sitio web",
              "match": [
                "sitio",
                "sitios",
                "web",
                "tienda",
                "pagina",
                "paginas",
                "internet"
              ],
              "then": {
                "go": "site"
              }
            },
            {
              "id": "3d",
              "label": "un objeto en 3D",
              "match": [
                "3d",
                "objeto",
                "objetos",
                "relieve",
                "escaneo",
                "escanear",
                "dimensiones"
              ],
              "then": {
                "go": "lab3d"
              }
            },
            {
              "id": "app",
              "label": "una app tuya",
              "match": [
                "app",
                "apps",
                "aplicacion",
                "aplicaciones",
                "herramienta",
                "programa",
                "software"
              ],
              "then": {
                "go": "muse"
              }
            },
            {
              "id": "ide",
              "label": "tu agente de código, si programas",
              "match": [
                "ide",
                "ides",
                "editor",
                "codigo",
                "code",
                "programar",
                "programas",
                "programo",
                "cursor",
                "antigravity",
                "claude",
                "vscode",
                "desarrollador",
                "desarrollo",
                "dev",
                "agente"
              ],
              "then": {
                "go": "ide"
              }
            }
          ],
          "skip": {
            "say": "De acuerdo. Pregúntame de nuevo cuando quieras."
          }
        },
        "site": {
          "ask": "¿Te lo abro?",
          "say": "Vitrine Studio hace un sitio web a partir de las fotos de tus creaciones. Añades tus piezas y compone las escenas y las páginas.",
          "yes": {
            "open": "@mnemosyne-plugins/artisan-studio",
            "action": "showTab",
            "say": "Te abro Vitrine Studio en tus creaciones.",
            "args": {
              "tab": "pieces"
            }
          },
          "no": {
            "say": "De acuerdo. Di «abre Vitrine Studio» cuando quieras."
          },
          "skip": {
            "open": "@mnemosyne-plugins/artisan-studio",
            "say": "Te abro Vitrine Studio."
          }
        },
        "lab3d": {
          "ask": "¿Te lo abro?",
          "say": "Lab 3D hace un objeto en 3D a partir de un vídeo o de fotos tomadas alrededor del objeto.",
          "yes": {
            "open": "@mnemosyne-plugins/lab-3d",
            "say": "Te abro Lab 3D."
          },
          "no": {
            "say": "De acuerdo. Di «abre Lab 3D» cuando quieras."
          },
          "skip": {
            "open": "@mnemosyne-plugins/lab-3d",
            "say": "Te abro Lab 3D."
          }
        },
        "muse": {
          "ask": "¿Te la abro?",
          "say": "Muse te hace preguntas sobre tu idea, una a la vez. Después prepara un proyecto real en tu disco y se lo entrega al agente de tu editor de código.",
          "yes": {
            "open": "@mnemosyne-plugins/muse",
            "say": "Te abro Muse."
          },
          "no": {
            "say": "De acuerdo. Di «abre Muse» cuando quieras."
          },
          "skip": {
            "open": "@mnemosyne-plugins/muse",
            "say": "Te abro Muse."
          }
        },
        "openedSite": {
          "ask": "¿Quieres que te acompañe?",
          "yes": {
            "open": "@mnemosyne-plugins/artisan-studio",
            "action": "showTab",
            "say": "Todo empieza por tus creaciones: añade las fotos de una pieza y Vitrine Studio compone sus escenas.",
            "args": {
              "tab": "pieces"
            }
          },
          "no": {
            "say": "De acuerdo, te dejo trabajar."
          }
        },
        "opened3d": {
          "ask": "¿Quieres que te acompañe?",
          "yes": {
            "say": "Para empezar, graba un objeto girando a su alrededor y dale el vídeo a Lab 3D."
          },
          "no": {
            "say": "De acuerdo, te dejo trabajar."
          }
        },
        "openedMuse": {
          "ask": "¿Quieres que te acompañe?",
          "yes": {
            "say": "Describe tu idea a Muse con palabras sencillas. Te hace una pregunta a la vez."
          },
          "no": {
            "say": "De acuerdo, te dejo trabajar."
          }
        },
        "ide": {
          "ask": "¿Te abro la página que lo conecta?",
          "say": "Tu agente de código, Cursor, Antigravity o Claude Code, puede construir la app con tu memoria: solo hay que conectarlo a Mnemosyne.",
          "yes": {
            "say": "Te abro los Ajustes, página Agentes. Pulsa Conectar junto a tu agente, reinícialo y dile: configura Mnemosyne OS para mí.",
            "settings": {
              "page": "agents",
              "tab": "connect"
            }
          },
          "no": {
            "say": "De acuerdo. La encontrarás en los Ajustes, página Agentes."
          },
          "skip": {
            "say": "Te abro los Ajustes, página Agentes.",
            "settings": {
              "page": "agents",
              "tab": "connect"
            }
          }
        }
      },
      "refusedNote": "No te propongo {app}, me dijiste que no te interesaba.",
      "offer": {
        "after": [
          "crea-tus-propias-apps",
          "site.cartridges.muse",
          "site.cartridges.mnemohub",
          "site.cartridges.bmad"
        ],
        "node": "offer"
      },
      "onOpen": [
        {
          "app": "@mnemosyne-plugins/artisan-studio",
          "node": "openedSite"
        },
        {
          "app": "@mnemosyne-plugins/lab-3d",
          "node": "opened3d"
        },
        {
          "app": "@mnemosyne-plugins/muse",
          "node": "openedMuse"
        }
      ]
    }
  ],
  "fr": [
    {
      "guide": "create-apps",
      "page": "creer-tes-apps",
      "locale": "fr",
      "title": "Créer tes propres apps",
      "or": "ou",
      "start": "choose",
      "learns": [
        "door.refused",
        "option.preferred",
        "question.skipped"
      ],
      "names": {
        "@mnemosyne-plugins/artisan-studio": "Vitrine Studio",
        "@mnemosyne-plugins/lab-3d": "Lab 3D",
        "@mnemosyne-plugins/muse": "Muse"
      },
      "nodes": {
        "offer": {
          "ask": "Tu sais, c'est facile de créer tes propres apps. Tu veux que je t'explique ?",
          "yes": {
            "go": "choose"
          },
          "no": {
            "say": "D'accord, je ne te le proposerai plus. Tu pourras toujours me demander comment créer une app."
          },
          "skip": {
            "go": "choose"
          }
        },
        "choose": {
          "ask": "Tu penses à quoi, {options} ?",
          "say": "C'est simple : tu me dis ce que tu veux faire, et je t'emmène vers l'app qui le fait.",
          "options": [
            {
              "id": "site",
              "label": "un site",
              "match": [
                "site",
                "sites",
                "vitrine",
                "boutique",
                "web",
                "internet",
                "page",
                "pages"
              ],
              "then": {
                "go": "site"
              }
            },
            {
              "id": "3d",
              "label": "un objet en 3D",
              "match": [
                "3d",
                "objet",
                "objets",
                "relief",
                "scan",
                "scanner",
                "dimensions"
              ],
              "then": {
                "go": "lab3d"
              }
            },
            {
              "id": "app",
              "label": "une app à toi",
              "match": [
                "app",
                "apps",
                "appli",
                "application",
                "applications",
                "outil",
                "logiciel",
                "programme"
              ],
              "then": {
                "go": "muse"
              }
            },
            {
              "id": "ide",
              "label": "ton agent de code, si tu développes",
              "match": [
                "ide",
                "ides",
                "editeur",
                "code",
                "coder",
                "codes",
                "cursor",
                "antigravity",
                "claude",
                "vscode",
                "developpeur",
                "developpe",
                "developper",
                "dev",
                "agent"
              ],
              "then": {
                "go": "ide"
              }
            }
          ],
          "skip": {
            "say": "D'accord. Tu pourras me redemander quand tu veux."
          }
        },
        "site": {
          "ask": "Je te l'ouvre ?",
          "say": "Vitrine Studio fait un site à partir des photos de tes créations. Tu poses tes pièces, il compose les scènes et les pages.",
          "yes": {
            "open": "@mnemosyne-plugins/artisan-studio",
            "action": "showTab",
            "say": "Je t'ouvre Vitrine Studio sur tes créations.",
            "args": {
              "tab": "pieces"
            }
          },
          "no": {
            "say": "D'accord. Dis « ouvre Vitrine Studio » quand tu veux."
          },
          "skip": {
            "open": "@mnemosyne-plugins/artisan-studio",
            "say": "Je t'ouvre Vitrine Studio."
          }
        },
        "lab3d": {
          "ask": "Je te l'ouvre ?",
          "say": "Lab 3D fait un objet en 3D à partir d'une vidéo ou de photos prises tout autour de l'objet.",
          "yes": {
            "open": "@mnemosyne-plugins/lab-3d",
            "say": "Je t'ouvre Lab 3D."
          },
          "no": {
            "say": "D'accord. Dis « ouvre Lab 3D » quand tu veux."
          },
          "skip": {
            "open": "@mnemosyne-plugins/lab-3d",
            "say": "Je t'ouvre Lab 3D."
          }
        },
        "muse": {
          "ask": "Je te l'ouvre ?",
          "say": "Muse te pose des questions sur ton idée, une à la fois. Elle prépare ensuite un vrai projet sur ton disque et le confie à l'agent de ton éditeur de code.",
          "yes": {
            "open": "@mnemosyne-plugins/muse",
            "say": "Je t'ouvre Muse."
          },
          "no": {
            "say": "D'accord. Dis « ouvre Muse » quand tu veux."
          },
          "skip": {
            "open": "@mnemosyne-plugins/muse",
            "say": "Je t'ouvre Muse."
          }
        },
        "openedSite": {
          "ask": "Tu veux que je t'accompagne ?",
          "yes": {
            "open": "@mnemosyne-plugins/artisan-studio",
            "action": "showTab",
            "say": "Tout part de tes créations : ajoute les photos d'une pièce, et Vitrine Studio compose ses scènes.",
            "args": {
              "tab": "pieces"
            }
          },
          "no": {
            "say": "D'accord, je te laisse faire."
          }
        },
        "opened3d": {
          "ask": "Tu veux que je t'accompagne ?",
          "yes": {
            "say": "Pour commencer, filme un objet en tournant tout autour, puis donne la vidéo à Lab 3D."
          },
          "no": {
            "say": "D'accord, je te laisse faire."
          }
        },
        "openedMuse": {
          "ask": "Tu veux que je t'accompagne ?",
          "yes": {
            "say": "Décris ton idée à Muse avec des mots simples. Elle te pose une question à la fois."
          },
          "no": {
            "say": "D'accord, je te laisse faire."
          }
        },
        "ide": {
          "ask": "Je t'ouvre la page qui le connecte ?",
          "say": "Ton agent de code, Cursor, Antigravity ou Claude Code, peut construire l'app avec ta mémoire : il suffit de le brancher sur Mnemosyne.",
          "yes": {
            "say": "Je t'ouvre les Réglages, page Agents. Clique sur Connecter à côté de ton agent, redémarre-le, puis dis-lui : configure Mnemosyne OS pour moi.",
            "settings": {
              "page": "agents",
              "tab": "connect"
            }
          },
          "no": {
            "say": "D'accord. Tu la trouveras dans les Réglages, page Agents."
          },
          "skip": {
            "say": "Je t'ouvre les Réglages, page Agents.",
            "settings": {
              "page": "agents",
              "tab": "connect"
            }
          }
        }
      },
      "refusedNote": "Je ne te propose pas {app}, tu m'avais dit que ça ne t'intéressait pas.",
      "offer": {
        "after": [
          "creer-tes-apps",
          "site.cartridges.muse",
          "site.cartridges.mnemohub",
          "site.cartridges.bmad"
        ],
        "node": "offer"
      },
      "onOpen": [
        {
          "app": "@mnemosyne-plugins/artisan-studio",
          "node": "openedSite"
        },
        {
          "app": "@mnemosyne-plugins/lab-3d",
          "node": "opened3d"
        },
        {
          "app": "@mnemosyne-plugins/muse",
          "node": "openedMuse"
        }
      ]
    }
  ]
};
