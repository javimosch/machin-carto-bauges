# chalet_large (chalet): 12.5 x 9.5 m, 3 floor(s), gable roof at 55%
size 12.5 9.5
floors 3 2.5 ground=2.6
roof gable h=2.61 over=1.2
mat wall mat=materials/planks.mat size=2
mat roof mat=materials/slate_dark.mat size=2
mat core mat=materials/rubble.mat size=1
mat door color=#6b4a35
mat trim color=#8a6a4c
mat metal color=#5a4332
module door door 1.1 2.2
module win window 1.0 1.4 sill=0.9 shutters
module bal window 1.0 1.9 sill=0.1 shutters balcony
module small window 0.6 0.8 sill=1.1
module big door 2.2 2.3
facade front 0 : win win door win win
facade front 1-2 : bal bal bal bal bal
facade back * : small . small .
facade left * : . small
facade right * : small
chimney 3.5 0
