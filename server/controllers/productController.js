const mongoose = require('mongoose');
const product = require('../models/product')

const createProduct = async (req, res) => {
    try {
        const inputData = req.body;
        if (!inputData) {
            return res.status(400).json({
                message: "Please fill all the Field Required"
            })
        }
        const existingUser = await product.findOne({ product_code:inputData.product_code })
        if (existingUser) {
            return res.status(400).json({
                message: "Product Already Exist Thank you!"
            })

        }
        const create = await product.create(inputData);
        if (create) {
           return  res.status(201).json({
                message: "Congratulation! You have SuccessFully created a product"
            })
        } else {
            return res.status(400).json({
                message: "Product Created UnSuccessfully"
            })
        }

    } catch (error) {
        console.log(error)
        return res.status(500).json({
            message: "Internal Server Error"
        })
    }
}

const productFindByCode = async (req, res) => {
    try {
        const findProduct = await product.findOne({ product_code: req.params.product_code })
        console.log(findProduct)
        if (!findProduct) {
           return  res.status(404).json({
                message: "Product Not Found !!"
            })
        }

        res.status(200).json(findProduct);
    } catch (error) {
       return  res.status(500).json({
            message: "Internal Server Error"
        })
    }
}

const updateProduct = async (req, res) => {
    try {
        const inputData=req.body;
        const updateProduct = await product.findOneAndUpdate({ product_code: req.params.product_code },inputData,{new:true})
       
        if (!updateProduct) {
            return res.status(404).json({
                message: "Product Not Found !!"
            })
        }

       return  res.status(200).json({
            message:"Product Updated Succesfully",
            inputData
        });
    } catch (error) {
        console.log(error)
         return res.status(500).json({
            message: "Internal Server Error"
        })
    }
}

const deleteProduct = async (req, res) => {
    try {
        const deleteProduct = await product.findOneAndDelete({ product_code: req.params.product_code })
        if (!deleteProduct) {
           return  res.status(404).json({
                message: "Product Not Found !!"
            })
        }

         return res.status(200).json({
            message:"Product Deleted Successfully"
        });
    } catch (error) {
        return  res.status(500).json({
            message: "Internal Server Error"
        })
    }
}

module.exports = { createProduct, productFindByCode ,updateProduct,deleteProduct}