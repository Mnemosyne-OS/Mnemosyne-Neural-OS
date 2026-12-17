# MediaPipe models

The three model files in this folder are Google's MediaPipe models, shipped
unchanged. They are not covered by the AGPL of the rest of this repository:
they are distributed under the Apache License 2.0, whose text is in
`LICENSE-APACHE-2.0.txt` next to them.

| File | MediaPipe task | sha256 |
|------|----------------|--------|
| `hand_landmarker.task` | Hand Landmarker (full) | `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1` |
| `face_landmarker.task` | Face Landmarker | `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff` |
| `blaze_face_short_range.tflite` | Face Detector (BlazeFace short range) | `b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f` |

Each file is byte-identical to the one published with its model card in the
repositories that the MediaPipe guides link as the model's card:

- https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full
- https://huggingface.co/litert-community/MediaPipe-FaceLandmarker
- https://huggingface.co/litert-community/MediaPipe-FaceDetector-BlazeFace-Short-Range

Every model inside the two `.task` bundles has a Google model card that reads
"LICENSED UNDER Apache License, Version 2.0":

| Model card | Covers |
|------------|--------|
| Model Card Hand Tracking (Lite/Full) with Fairness, Oct 2021 | palm detector and hand landmarks of `hand_landmarker.task` |
| MediaPipe BlazeFace Model Card (Short Range) | `blaze_face_short_range.tflite` and the face detector of `face_landmarker.task` |
| Model Card MediaPipe Face Mesh V2 | the face landmarks of `face_landmarker.task` |
| Model Card Blendshape V2 | the blendshapes of `face_landmarker.task` |

`face_landmarker.task` also carries `geometry_pipeline_metadata_landmarks.binarypb`,
the binary form of `geometry_pipeline_metadata_landmarks.pbtxt` in the
google-ai-edge/mediapipe repository (Apache-2.0).

Guides: https://ai.google.dev/edge/mediapipe/solutions/guide
The runtime that loads them is the `@mediapipe/tasks-vision` npm package
(Apache-2.0), installed as a dependency.
