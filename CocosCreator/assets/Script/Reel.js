var Machine = require("Machine");

cc.Class({
    extends: cc.Component,

    properties: {
        machine: {
            default: null,
            type: Machine
        }
    },

    // use this for initialization
    onLoad: function () {

    },

  
  onAnimCompleted: function (num) {
    this.machine.onSpinCompleted(num);
  }

    // called every frame, uncomment this function to activate update callback
    // update: function (dt) {

    // },
});
