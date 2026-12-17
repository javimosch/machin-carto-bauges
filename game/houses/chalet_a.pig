# chalet_a (chalet): 9 x 8 m, 2 floor(s), gable roof at 62%
size 9 8
floors 2 2.6 ground=2.6
roof gable h=2.48 over=1
mat wall mat=materials/planks.mat size=2
mat roof mat=materials/slate_pale.mat size=2
mat core mat=materials/rubble.mat size=1
mat door color=#6b4a35
mat trim color=#8a6a4c
mat metal color=#5a4332
module door door 1.1 2.2
module win window 1.0 1.4 sill=0.9 shutters
module bal window 1.0 1.9 sill=0.1 shutters balcony
module small window 0.6 0.8 sill=1.1
module big door 2.2 2.3
facade front 0 : win door win
facade front 1-1 : bal bal bal
facade back * : small .
facade left * : . small
facade right * : small
chimney 2.5 0
